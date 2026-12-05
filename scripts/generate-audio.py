#!/usr/bin/env python3
"""
湖南攸县碰胡 — 离线中文语音包 & 国风湘韵无缝循环 BGM 生成脚本

功能：
1. 调用 Microsoft Edge Neural TTS (`edge-tts`) 生成女声 (`zh-CN-XiaoxiaoNeural`) 与男声 (`zh-CN-YunxiNeural`)
   双套高清中文语音包（20 张字牌 + 18 个动作/牌型 + 6 条湘味快捷语，共 44×2 = 88 条 .mp3）。
2. 对每条语音执行高精度首尾静音裁剪（保留 15ms 前置缓冲防切辅音、38ms 尾韵）、80Hz 高通去低频、
   统一响度归一化与防削波限幅，确保出牌播报零延迟、清晰洪亮。
3. 使用 NumPy + SciPy 物理建模合成两首国风湘韵无缝循环背景音乐：
   - lobby_bgm.mp3 《洣水雅韵》（D 宫五声调式，古筝 Karplus-Strong 拨弦与刮奏 + 竹笛颤音旋律 + 中阮低音 + 立体声厅堂混响）
   - table_bgm.mp3 《湘亭对弈》（G 宫五声调式，轻弹古筝 + 琵琶分解和弦 + 柔和竹笛 + 轻木鱼/碰铃 + 人声频段避让均衡）
   采用循环尾音回绕（Circular Reverb Tail Wrap-Around）实现 100% 数学级无缝循环。
4. 生成 `packages/client/public/audio/manifest.json` 并自动调用 `ffprobe` 逐文件校验时长与解码完整性。
"""

from __future__ import annotations

import asyncio
import json
import math
import os
import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from typing import Any

import edge_tts
import numpy as np
from scipy import signal

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
AUDIO_ROOT = PROJECT_ROOT / "packages" / "client" / "public" / "audio"
VOICE_ROOT = AUDIO_ROOT / "voice"
BGM_ROOT = AUDIO_ROOT / "bgm"
MANIFEST_PATH = AUDIO_ROOT / "manifest.json"

# ---------------------------------------------------------------------------
# Voice Catalog (aligned with packages/shared/src/constants.ts)
# ---------------------------------------------------------------------------
VOICE_PACKS = {
    "female": {
        "label": "标准女声",
        "voice": "zh-CN-XiaoxiaoNeural",
    },
    "male": {
        "label": "沉稳男声",
        "voice": "zh-CN-YunxiNeural",
    },
}

# (key, spoken_text, display_label, category, rate, pitch_female, pitch_male)
VOICE_ITEMS: list[tuple[str, str, str, str, str, str, str]] = [
    # 10 Small tiles (小一 ~ 小十)
    ("tile_s1", "小一", "小一", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s2", "小二", "小二", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s3", "小三", "小三", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s4", "小四", "小四", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s5", "小五", "小五", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s6", "小六", "小六", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s7", "小七", "小七", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s8", "小八", "小八", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s9", "小九", "小九", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_s10", "小十", "小十", "tile", "+10%", "+0Hz", "+0Hz"),
    # 10 Big tiles (spoken naturally as 大一~大十 to avoid 大陆/大肆 mispronunciation)
    ("tile_b1", "大一", "大壹", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b2", "大二", "大贰", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b3", "大三", "大叁", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b4", "大四", "大肆", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b5", "大五", "大伍", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b6", "大六", "大陆", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b7", "大七", "大柒", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b8", "大八", "大捌", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b9", "大九", "大玖", "tile", "+10%", "+0Hz", "+0Hz"),
    ("tile_b10", "大十", "大拾", "tile", "+10%", "+0Hz", "+0Hz"),
    # 18 Action & Hu-type callouts
    ("act_chi", "吃！", "吃！", "action", "+6%", "+2Hz", "+1Hz"),
    ("act_peng", "碰！", "碰！", "action", "+6%", "+3Hz", "+2Hz"),
    ("act_sao", "扫！", "扫！", "action", "+6%", "+2Hz", "+1Hz"),
    ("act_chou_sao", "臭扫！", "臭扫！", "action", "+6%", "+2Hz", "+1Hz"),
    ("act_pao", "跑！", "跑！", "action", "+6%", "+3Hz", "+2Hz"),
    ("act_ti", "提！", "提！", "action", "+6%", "+3Hz", "+2Hz"),
    ("act_opening_ti", "起手提！", "起手提！", "action", "+6%", "+4Hz", "+2Hz"),
    ("act_hu", "胡了！", "胡了！", "action", "+4%", "+5Hz", "+3Hz"),
    ("act_zimo", "自摸！", "自摸！", "action", "+4%", "+5Hz", "+3Hz"),
    ("act_dianpao", "点炮！", "点炮！", "action", "+5%", "+2Hz", "+1Hz"),
    ("act_penghu", "碰胡！", "碰胡！", "action", "+4%", "+5Hz", "+3Hz"),
    ("act_saohu", "扫胡！", "扫胡！", "action", "+4%", "+5Hz", "+3Hz"),
    ("act_paohu", "跑胡！", "跑胡！", "action", "+4%", "+5Hz", "+3Hz"),
    ("act_tihu", "提胡！", "提胡！", "action", "+4%", "+5Hz", "+3Hz"),
    ("act_wufu", "五福！", "五福！", "action", "+2%", "+6Hz", "+4Hz"),
    ("act_tianhu", "天胡！", "天胡！", "action", "+2%", "+6Hz", "+4Hz"),
    ("act_dihu", "地胡！", "地胡！", "action", "+2%", "+6Hz", "+4Hz"),
    ("act_draw", "黄庄！", "黄庄！", "action", "+0%", "-2Hz", "-2Hz"),
    # 6 Quick chat messages (exact match with QUICK_CHAT_MESSAGES in constants.ts)
    ("chat_0", "快点出牌呀，花儿都谢了！", "快点出牌呀，花儿都谢了！", "chat", "+5%", "+1Hz", "+0Hz"),
    ("chat_1", "这把牌真好，大家小心咯！", "这把牌真好，大家小心咯！", "chat", "+5%", "+2Hz", "+1Hz"),
    ("chat_2", "哎呀，差点就五福了！", "哎呀，差点就五福了！", "chat", "+4%", "+2Hz", "+1Hz"),
    ("chat_3", "碰得好，再来一张！", "碰得好，再来一张！", "chat", "+5%", "+3Hz", "+2Hz"),
    ("chat_4", "承让承让，手气不错！", "承让承让，手气不错！", "chat", "+4%", "+2Hz", "+1Hz"),
    ("chat_5", "莫急莫急，容我想想。", "莫急莫急，容我想想。", "chat", "+2%", "+0Hz", "+0Hz"),
]


# ---------------------------------------------------------------------------
# Audio Utility Helpers
# ---------------------------------------------------------------------------
def run_cmd(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def write_wav_pcm16(path: Path, samples: np.ndarray, sample_rate: int) -> None:
    """Write mono (N,) or stereo (N, 2) float32/float64 array in [-1, 1] to 16-bit PCM WAV."""
    clipped = np.clip(samples, -1.0, 1.0)
    pcm = np.round(clipped * 32767.0).astype("<i2")
    n_channels = 1 if pcm.ndim == 1 else pcm.shape[1]
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(n_channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())


def read_wav_mono(path: Path) -> tuple[np.ndarray, int]:
    with wave.open(str(path), "rb") as wf:
        sr = wf.getframerate()
        ch = wf.getnchannels()
        frames = wf.readframes(wf.getnframes())
    data = np.frombuffer(frames, dtype="<i2").astype(np.float64) / 32768.0
    if ch > 1:
        data = data.reshape(-1, ch).mean(axis=1)
    return data, sr


def ffprobe_info(path: Path) -> dict[str, Any]:
    res = run_cmd([
        "ffprobe",
        "-v", "error",
        "-select_streams", "a:0",
        "-show_entries", "format=duration,size,bit_rate:stream=codec_name,sample_rate,channels",
        "-of", "json",
        str(path),
    ])
    data = json.loads(res.stdout)
    fmt = data.get("format", {})
    stream = (data.get("streams") or [{}])[0]
    return {
        "duration": round(float(fmt.get("duration", 0.0)), 3),
        "size": int(fmt.get("size", path.stat().st_size)),
        "bit_rate": int(fmt.get("bit_rate", 0)),
        "codec": stream.get("codec_name", ""),
        "sample_rate": int(stream.get("sample_rate", 0)),
        "channels": int(stream.get("channels", 0)),
    }


# ---------------------------------------------------------------------------
# Part 1: Edge-TTS Voice Synthesis & Precision Silence Trimming
# ---------------------------------------------------------------------------
def process_voice_audio(raw_mp3: Path, out_mp3: Path, category: str) -> None:
    """Decode raw TTS MP3 -> high-pass -> precision trim -> normalize -> encode crisp 48kbps MP3."""
    sr_target = 24000
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_wav_in = Path(tmpdir) / "in.wav"
        tmp_wav_out = Path(tmpdir) / "out.wav"

        run_cmd([
            "ffmpeg", "-y", "-v", "error",
            "-i", str(raw_mp3),
            "-ar", str(sr_target), "-ac", "1", "-c:a", "pcm_s16le",
            str(tmp_wav_in),
        ])

        audio, sr = read_wav_mono(tmp_wav_in)
        if len(audio) == 0:
            raise RuntimeError(f"Empty decoded audio for {raw_mp3}")

        # Gentle 80Hz high-pass to clean DC offset & sub-bass rumble
        sos_hp = signal.butter(2, 80.0, btype="highpass", fs=sr, output="sos")
        audio = signal.sosfiltfilt(sos_hp, audio)

        # Short-time RMS envelope (5ms window) for accurate consonant-safe trimming
        win = max(1, int(sr * 0.005))
        sq = audio * audio
        kernel = np.ones(win, dtype=np.float64) / win
        rms_env = np.sqrt(np.maximum(np.convolve(sq, kernel, mode="same"), 1e-16))
        peak_env = float(np.max(rms_env))

        if peak_env > 1e-5:
            # Start threshold -38 dB relative to peak; end threshold -42 dB relative to peak
            start_thresh = peak_env * (10.0 ** (-38.0 / 20.0))
            end_thresh = peak_env * (10.0 ** (-42.0 / 20.0))

            above_start = np.where(rms_env >= start_thresh)[0]
            above_end = np.where(rms_env >= end_thresh)[0]

            if len(above_start) > 0 and len(above_end) > 0:
                pre_pad = int(sr * 0.015)   # 15 ms pre-pad protects plosives/fricatives (p/t/ch/s/x)
                post_pad = int(sr * 0.042)  # 42 ms natural tail
                start_idx = max(0, int(above_start[0]) - pre_pad)
                end_idx = min(len(audio), int(above_end[-1]) + post_pad)
                audio = audio[start_idx:end_idx]

        # Normalize to consistent clear vocal loudness
        cur_rms = float(np.sqrt(np.mean(audio * audio) + 1e-12))
        target_rms = 10.0 ** ((-15.0 if category != "chat" else -16.0) / 20.0)
        gain = min(target_rms / cur_rms, 6.0)
        audio = audio * gain

        # Smooth soft limiter to prevent any clipping above -1.0 dBFS (0.891)
        ceiling = 0.89
        peak = float(np.max(np.abs(audio)))
        if peak > ceiling:
            audio = ceiling * np.tanh(audio / ceiling)

        # Micro fade-in (4ms) & fade-out (16ms) for zero-click playback
        fi = min(int(sr * 0.004), len(audio) // 4)
        fo = min(int(sr * 0.016), len(audio) // 3)
        if fi > 1:
            audio[:fi] *= np.linspace(0.0, 1.0, fi)
        if fo > 1:
            audio[-fo:] *= np.linspace(1.0, 0.0, fo)

        write_wav_pcm16(tmp_wav_out, audio, sr)

        out_mp3.parent.mkdir(parents=True, exist_ok=True)
        run_cmd([
            "ffmpeg", "-y", "-v", "error",
            "-i", str(tmp_wav_out),
            "-c:a", "libmp3lame",
            "-b:a", "48k",
            "-ar", str(sr_target),
            "-ac", "1",
            "-id3v2_version", "3",
            str(out_mp3),
        ])


async def synth_one_voice(
    sem: asyncio.Semaphore,
    pack_id: str,
    voice_name: str,
    item: tuple[str, str, str, str, str, str, str],
) -> tuple[str, str, Path]:
    key, spoken_text, _label, category, rate, pitch_f, pitch_m = item
    pitch = pitch_f if pack_id == "female" else pitch_m
    out_mp3 = VOICE_ROOT / pack_id / f"{key}.mp3"

    async with sem:
        last_err: Exception | None = None
        for attempt in range(4):
            try:
                with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
                    raw_path = Path(tf.name)
                try:
                    comm = edge_tts.Communicate(
                        text=spoken_text,
                        voice=voice_name,
                        rate=rate,
                        pitch=pitch,
                    )
                    await comm.save(str(raw_path))
                    if raw_path.stat().st_size < 200:
                        raise RuntimeError("TTS returned tiny/empty mp3")
                    await asyncio.to_thread(process_voice_audio, raw_path, out_mp3, category)
                    return pack_id, key, out_mp3
                finally:
                    raw_path.unlink(missing_ok=True)
            except Exception as exc:
                last_err = exc
                await asyncio.sleep(0.8 * (attempt + 1))
        raise RuntimeError(f"Failed TTS for {pack_id}/{key} ({spoken_text}): {last_err}")


async def generate_all_voices() -> None:
    sem = asyncio.Semaphore(6)
    tasks = []
    for pack_id, meta in VOICE_PACKS.items():
        for item in VOICE_ITEMS:
            tasks.append(synth_one_voice(sem, pack_id, meta["voice"], item))

    total = len(tasks)
    done = 0
    print(f"[Voice] Synthesizing {total} neural Chinese voice clips ({len(VOICE_PACKS)} packs × {len(VOICE_ITEMS)} clips)...")
    for coro in asyncio.as_completed(tasks):
        pack_id, key, _ = await coro
        done += 1
        if done % 15 == 0 or done == total:
            print(f"  -> Voice progress: {done}/{total} (latest: {pack_id}/{key})")


# ---------------------------------------------------------------------------
# Part 2: Physical-Modeling Chinese Guofeng Xiangyun BGM Synthesizer
# ---------------------------------------------------------------------------
SR_BGM = 44100


def note_to_freq(note: str) -> float:
    """Convert scientific pitch notation (e.g. 'D4', 'F#5', 'Bb3') to Hz."""
    names = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
    base = names[note[0].upper()]
    idx = 1
    if len(note) > idx and note[idx] in "#b":
        base += 1 if note[idx] == "#" else -1
        idx += 1
    octave = int(note[idx:])
    midi = (octave + 1) * 12 + base
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def synth_guzheng_note(
    freq: float,
    duration: float,
    velocity: float = 0.75,
    brightness: float = 0.58,
    vibrato: bool = False,
    rng: np.random.Generator | None = None,
) -> np.ndarray:
    """
    Extended Karplus-Strong physical model of a Chinese Guzheng (古筝) nylon-wound silk string:
    - Filtered noise burst + pick-position comb notch + warm fundamental impulse
    - Exact fractional-delay allpass/linear interpolation for pure pentatonic intonation
    - Natural frequency-dependent silk string damping
    - Subtle soundboard body resonance filter
    """
    if rng is None:
        rng = np.random.default_rng()

    n_samples = int(duration * SR_BGM)
    period = SR_BGM / freq
    d_int = int(math.floor(period))
    frac = period - d_int
    if d_int < 2:
        return np.zeros(n_samples, dtype=np.float64)

    # Excitation burst: soft warm pluck (pink-ish filtered noise + gentle sine transient)
    exc = rng.standard_normal(d_int + 2)
    # Low-pass excitation based on brightness & velocity
    lp_alpha = np.clip(0.18 + 0.52 * brightness * (0.6 + 0.4 * velocity), 0.15, 0.85)
    for i in range(1, len(exc)):
        exc[i] = lp_alpha * exc[i] + (1.0 - lp_alpha) * exc[i - 1]
    # Pick position comb (pluck around 1/6 of string length for sweet Guzheng chime)
    pick_delay = max(1, int(d_int * 0.17))
    exc_comb = exc.copy()
    if pick_delay < len(exc):
        exc_comb[pick_delay:] -= 0.42 * exc[:-pick_delay]
    # Normalize burst & blend gentle fundamental impulse for solid low/mid tone
    exc_comb /= max(np.max(np.abs(exc_comb)), 1e-6)
    t_exc = np.arange(len(exc_comb)) / SR_BGM
    exc_comb = 0.72 * exc_comb + 0.28 * np.sin(2.0 * np.pi * freq * t_exc)

    # Decay factor calibrated so lower strings ring longer and upper strings sparkle
    decay_time = max(1.0, min(4.2, 2.8 * (330.0 / max(freq, 120.0)) ** 0.45))
    loop_gain = min(0.9988, 10.0 ** (-3.0 * period / (decay_time * SR_BGM)))
    damp = np.clip(0.50 + 0.20 * (1.0 - brightness), 0.42, 0.74)

    # Vectorized block-by-block Karplus-Strong synthesis (super fast in NumPy!)
    out = np.zeros(n_samples + d_int + 2, dtype=np.float64)
    out[: len(exc_comb)] = exc_comb * velocity

    # Process one period at a time using slice operations
    pos = d_int + 2
    while pos < n_samples:
        step = min(d_int - 2, n_samples - pos)
        if step <= 0:
            break
        # Fractional linear interpolation of delayed samples
        s0 = out[pos - d_int : pos - d_int + step]
        s1 = out[pos - d_int - 1 : pos - d_int - 1 + step]
        interp = (1.0 - frac) * s0 + frac * s1
        # Two-point weighted averaging lowpass filter for natural silk-string damping
        s_prev = out[pos - d_int - 2 : pos - d_int - 2 + step]
        filtered = (1.0 - damp) * interp + damp * s_prev
        out[pos : pos + step] = loop_gain * filtered
        pos += step

    y = out[:n_samples]

    # Subtle Chinese Guzheng wooden soundboard resonance (gentle warmth at ~280Hz & ~900Hz)
    sos_body = signal.butter(2, [140.0, 4800.0], btype="bandpass", fs=SR_BGM, output="sos")
    y = 0.78 * y + 0.28 * signal.sosfilt(sos_body, y)

    # Optional subtle Guzheng pitch shimmer (吟) via gentle amplitude/phase chorus feel
    if vibrato:
        t = np.arange(n_samples) / SR_BGM
        vib_env = np.clip((t - 0.16) / 0.35, 0.0, 1.0)
        y *= 1.0 + 0.045 * vib_env * np.sin(2.0 * np.pi * 4.6 * t)

    # Clean attack & smooth tail fade
    att = min(int(SR_BGM * 0.004), n_samples)
    rel = min(int(SR_BGM * 0.12), n_samples // 3)
    if att > 1:
        y[:att] *= np.linspace(0.0, 1.0, att)
    if rel > 1:
        y[-rel:] *= np.linspace(1.0, 0.0, rel) ** 1.5

    return y * 0.52


def synth_pipa_ruan_note(
    freq: float,
    duration: float,
    velocity: float = 0.6,
    warmth: float = 0.65,
    rng: np.random.Generator | None = None,
) -> np.ndarray:
    """Short, woody, rounded Chinese Ruan / Pipa plucked accompaniment note."""
    if rng is None:
        rng = np.random.default_rng()
    n_samples = int(duration * SR_BGM)
    t = np.arange(n_samples) / SR_BGM

    # Harmonic plucked synthesis + woody attack click
    tau1 = min(duration * 0.45, 0.55 * (260.0 / max(freq, 90.0)) ** 0.4)
    tau2 = tau1 * 0.45
    tau3 = tau1 * 0.22

    y = (
        1.00 * np.sin(2 * np.pi * freq * t) * np.exp(-t / max(tau1, 0.08))
        + (0.52 - 0.18 * warmth) * np.sin(2 * np.pi * 2 * freq * t + 0.3) * np.exp(-t / max(tau2, 0.05))
        + (0.24 - 0.10 * warmth) * np.sin(2 * np.pi * 3 * freq * t + 0.7) * np.exp(-t / max(tau3, 0.03))
        + 0.08 * np.sin(2 * np.pi * 4 * freq * t) * np.exp(-t / max(tau3 * 0.6, 0.02))
    )

    # Subtle plectrum wood tap (10ms filtered noise)
    tap_len = min(int(SR_BGM * 0.015), n_samples)
    noise = rng.standard_normal(tap_len) * np.exp(-np.arange(tap_len) / (SR_BGM * 0.0035))
    sos_tap = signal.butter(2, [500.0, 2400.0], btype="bandpass", fs=SR_BGM, output="sos")
    y[:tap_len] += 0.22 * signal.sosfilt(sos_tap, noise)

    att = min(int(SR_BGM * 0.003), n_samples)
    rel = min(int(SR_BGM * 0.05), n_samples // 3)
    if att > 1:
        y[:att] *= np.linspace(0.0, 1.0, att)
    if rel > 1:
        y[-rel:] *= np.linspace(1.0, 0.0, rel)

    return y * velocity * 0.36


def synth_zhudi_note(
    freq: float,
    duration: float,
    velocity: float = 0.6,
    prev_freq: float | None = None,
    rng: np.random.Generator | None = None,
) -> np.ndarray:
    """
    Expressive Chinese Bamboo Flute (竹笛 / 箫韵) synthesis:
    - Smooth legato slide from previous pitch (if provided)
    - Delayed natural vibrato (5.1 Hz)
    - Warm bamboo harmonic balance (1st + airy 2nd + delicate 3rd + faint dimo membrane sheen)
    - Filtered breath chiff at note onset + soft breath halo
    """
    if rng is None:
        rng = np.random.default_rng()
    n_samples = int(duration * SR_BGM)
    t = np.arange(n_samples) / SR_BGM

    # Pitch contour: subtle grace-note glide + delayed expressive vibrato
    freq_curve = np.full(n_samples, freq, dtype=np.float64)
    if prev_freq is not None and abs(prev_freq - freq) > 1.0:
        glide_len = min(int(SR_BGM * 0.065), n_samples // 4)
        if glide_len > 1:
            g = np.linspace(0.0, 1.0, glide_len)
            smooth = 0.5 - 0.5 * np.cos(np.pi * g)
            freq_curve[:glide_len] = prev_freq + (freq - prev_freq) * smooth

    vib_onset = np.clip((t - 0.22) / 0.35, 0.0, 1.0)
    vib_depth = 0.0065 * vib_onset * (1.0 - 0.35 * np.clip((t - duration + 0.18) / 0.18, 0.0, 1.0))
    inst_freq = freq_curve * (1.0 + vib_depth * np.sin(2.0 * np.pi * 5.1 * t))
    phase = 2.0 * np.pi * np.cumsum(inst_freq) / SR_BGM

    # Breath envelope: gentle swell, warm sustain, graceful release
    att_t = min(0.095, duration * 0.28)
    rel_t = min(0.14, duration * 0.30)
    env = np.ones(n_samples, dtype=np.float64)
    att_n = max(1, int(att_t * SR_BGM))
    rel_n = max(1, int(rel_t * SR_BGM))
    env[:att_n] = np.sin(0.5 * np.pi * np.linspace(0.0, 1.0, att_n)) ** 1.3
    env[-rel_n:] = np.cos(0.5 * np.pi * np.linspace(0.0, 1.0, rel_n)) ** 1.4
    # Subtle natural phrasing swell
    env *= 0.88 + 0.12 * np.sin(np.pi * np.clip(t / max(duration, 0.1), 0.0, 1.0))
    # Amplitude vibrato coupled with pitch vibrato
    env *= 1.0 + 0.05 * vib_onset * np.sin(2.0 * np.pi * 5.1 * t + 0.4)

    # Bamboo flute harmonic tone
    tone = (
        1.00 * np.sin(phase)
        + 0.27 * np.sin(2.0 * phase + 0.15)
        + 0.08 * np.sin(3.0 * phase + 0.40)
        + 0.025 * np.sin(4.0 * phase)
    )

    # Airy breath noise (narrowband around flute frequency + soft chiff at attack)
    raw_noise = rng.standard_normal(n_samples)
    lo_bp = max(250.0, min(freq * 0.75, 5000.0))
    hi_bp = max(lo_bp + 300.0, min(freq * 2.8, 7200.0))
    sos_air = signal.butter(2, [lo_bp, hi_bp], btype="bandpass", fs=SR_BGM, output="sos")
    air = signal.sosfilt(sos_air, raw_noise)
    air /= max(np.std(air), 1e-6)
    chiff_env = np.exp(-t / 0.045)
    breath = (0.045 * env + 0.08 * chiff_env) * air

    y = (tone * env + breath) * velocity * 0.24
    return y


def synth_woodblock(freq: float = 760.0, velocity: float = 0.25) -> np.ndarray:
    """Warm, soft temple woodblock (木鱼) pulse for relaxed teahouse rhythm."""
    dur = 0.11
    n = int(dur * SR_BGM)
    t = np.arange(n) / SR_BGM
    y = (
        np.sin(2 * np.pi * freq * t) * np.exp(-t / 0.020)
        + 0.45 * np.sin(2 * np.pi * (freq * 1.48) * t) * np.exp(-t / 0.012)
        + 0.18 * np.sin(2 * np.pi * (freq * 2.35) * t) * np.exp(-t / 0.007)
    )
    att = int(SR_BGM * 0.0015)
    if att > 1:
        y[:att] *= np.linspace(0.0, 1.0, att)
    return y * velocity * 0.30


def synth_chime(freq: float = 1567.98, velocity: float = 0.16) -> np.ndarray:
    """Delicate bronze pengling (碰铃) sparkle on phrase downbeats."""
    dur = 1.6
    n = int(dur * SR_BGM)
    t = np.arange(n) / SR_BGM
    y = (
        np.sin(2 * np.pi * freq * t) * np.exp(-t / 0.55)
        + 0.35 * np.sin(2 * np.pi * (freq * 2.756) * t) * np.exp(-t / 0.26)
        + 0.12 * np.sin(2 * np.pi * (freq * 5.404) * t) * np.exp(-t / 0.12)
    )
    att = int(SR_BGM * 0.002)
    if att > 1:
        y[:att] *= np.linspace(0.0, 1.0, att)
    return y * velocity * 0.22


def add_stereo_event(
    buf: np.ndarray,
    mono_wave: np.ndarray,
    start_sample: int,
    pan: float = 0.0,
) -> None:
    """Mix a mono wave into stereo buffer (N, 2) with constant-power panning (-1=L, +1=R)."""
    if start_sample >= len(buf) or len(mono_wave) == 0:
        return
    angle = (np.clip(pan, -1.0, 1.0) + 1.0) * (np.pi / 4.0)
    g_l = math.cos(angle)
    g_r = math.sin(angle)
    end_sample = min(len(buf), start_sample + len(mono_wave))
    seg = mono_wave[: end_sample - start_sample]
    buf[start_sample:end_sample, 0] += seg * g_l
    buf[start_sample:end_sample, 1] += seg * g_r


def apply_schroeder_stereo_reverb(
    stereo: np.ndarray,
    wet: float = 0.26,
    room_scale: float = 1.0,
) -> np.ndarray:
    """
    Lush wooden-pavilion stereo hall reverb using FFT convolution with a sculpted
    exponentially-decaying velvet-noise stereo impulse response (fast & artifact-free!).
    """
    rng = np.random.default_rng(20260518)
    ir_sec = 2.6 * room_scale
    ir_len = int(ir_sec * SR_BGM)
    t = np.arange(ir_len) / SR_BGM

    # Sculpt stereo room impulse response: early pavilion reflections + silky diffuse tail
    ir = np.zeros((ir_len, 2), dtype=np.float64)
    early_taps = [
        (0.017, 0.42, -0.55),
        (0.029, 0.36, 0.50),
        (0.043, 0.30, -0.35),
        (0.061, 0.25, 0.40),
        (0.083, 0.20, -0.25),
    ]
    for delay_s, amp, pan in early_taps:
        idx = int(delay_s * room_scale * SR_BGM)
        if idx < ir_len:
            ir[idx, 0] += amp * (0.5 - 0.5 * pan)
            ir[idx, 1] += amp * (0.5 + 0.5 * pan)

    # Diffuse late tail with warm wooden damping (low-pass filtered stereo noise)
    tail_env = np.exp(-t / (0.62 * room_scale)) * np.clip((t - 0.025) / 0.035, 0.0, 1.0)
    sos_warm = signal.butter(2, 3400.0, btype="lowpass", fs=SR_BGM, output="sos")
    for ch in range(2):
        n = rng.standard_normal(ir_len) * tail_env
        n = signal.sosfilt(sos_warm, n)
        ir[:, ch] += n * 0.14

    # Normalize IR energy cleanly
    ir_energy = np.sqrt(np.mean(np.sum(ir * ir, axis=0)))
    if ir_energy > 1e-6:
        ir /= ir_energy * 1.4

    out = np.zeros((len(stereo) + ir_len - 1, 2), dtype=np.float64)
    for ch in range(2):
        wet_sig = signal.fftconvolve(stereo[:, ch], ir[:, ch], mode="full")
        out[: len(stereo), ch] += stereo[:, ch] * (1.0 - wet * 0.35)
        out[:, ch] += wet_sig * wet
    return out


def fold_seamless_loop(
    audio_with_tail: np.ndarray,
    loop_samples: int,
    target_rms_db: float,
    vocal_scoop: bool = False,
) -> np.ndarray:
    """
    Fold all trailing note decays & reverb tails [loop_samples:] back onto [0:]
    so the loop boundary is 100% continuous with zero click and zero volume dip.
    """
    loop = audio_with_tail[:loop_samples].copy()
    tail = audio_with_tail[loop_samples:]
    if len(tail) > 0:
        # Wrap tail cleanly (even if tail is longer than a few seconds)
        offset = 0
        while offset < len(tail):
            chunk = tail[offset : offset + loop_samples]
            loop[: len(chunk)] += chunk
            offset += loop_samples

    # Gentle mastering EQ: remove sub-35Hz rumble, warm low end, optional vocal clarity scoop
    sos_hp = signal.butter(2, 38.0, btype="highpass", fs=SR_BGM, output="sos")
    for ch in range(2):
        loop[:, ch] = signal.sosfiltfilt(sos_hp, loop[:, ch])

    if vocal_scoop:
        # Subtle -3dB peaking dip around 2.3 kHz so Chinese voice announcements stand out effortlessly
        w0 = 2300.0 / (SR_BGM / 2.0)
        sos_lp = signal.butter(2, [1400.0, 3600.0], btype="bandpass", fs=SR_BGM, output="sos")
        for ch in range(2):
            mid = signal.sosfiltfilt(sos_lp, loop[:, ch])
            loop[:, ch] -= 0.28 * mid
        _ = w0

    # Normalize to comfortable, non-fatiguing background RMS
    rms = float(np.sqrt(np.mean(loop * loop) + 1e-12))
    target_rms = 10.0 ** (target_rms_db / 20.0)
    loop *= target_rms / rms

    # Gentle analog-style soft limiter at -1.5 dBFS
    ceiling = 0.84
    loop = ceiling * np.tanh(loop / ceiling)

    # Ensure exact periodic continuity at sample 0 / N-1 (tiny 8ms circular cross-smoothing)
    n_sm = int(SR_BGM * 0.008)
    alpha = np.linspace(0.0, 1.0, n_sm)[:, None]
    seam_end = loop[-n_sm:].copy()
    seam_start = loop[:n_sm].copy()
    # Gentle edge blending only if there's any tiny filter-edge discrepancy
    diff = seam_start[0:1] - seam_end[-1:]
    loop[:n_sm] -= diff * 0.5 * (1.0 - alpha)
    loop[-n_sm:] += diff * 0.5 * alpha

    return loop


def encode_bgm_mp3(stereo: np.ndarray, out_mp3: Path, bitrate: str = "80k") -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmpdir:
        wav_path = Path(tmpdir) / "bgm.wav"
        write_wav_pcm16(wav_path, stereo, SR_BGM)
        run_cmd([
            "ffmpeg", "-y", "-v", "error",
            "-i", str(wav_path),
            "-c:a", "libmp3lame",
            "-b:a", bitrate,
            "-ar", str(SR_BGM),
            "-ac", "2",
            "-id3v2_version", "3",
            str(out_mp3),
        ])


def generate_lobby_bgm(out_mp3: Path) -> None:
    """
    《洣水雅韵》 — 大厅国风湘韵民乐（D 宫五声调式 D-E-F#-A-B）
    16 小节 @ 84 BPM = 45.714 秒，结构 A - A' - B - A''，温暖典雅、无缝循环。
    """
    print("[BGM] Synthesizing 《洣水雅韵》 (lobby_bgm.mp3)...")
    rng = np.random.default_rng(1001)
    bpm = 84.0
    beat_s = 60.0 / bpm
    total_beats = 64.0  # 16 bars of 4/4
    loop_samples = int(round(total_beats * beat_s * SR_BGM))
    tail_samples = int(4.5 * SR_BGM)
    buf = np.zeros((loop_samples + tail_samples, 2), dtype=np.float64)

    # Chord progression in D Gong pentatonic (16 bars):
    # I(D) - VI(Bm) - IV/II(G/Em) - V(A) phrasing with warm open 5ths/9ths
    bar_chords = [
        # Phrase A (bars 0-3): Warm river sunrise
        ("D3", ["D4", "A4", "D5", "F#5", "A4", "E5", "F#5", "D5"]),
        ("B2", ["B3", "F#4", "B4", "D5", "F#4", "A4", "D5", "B4"]),
        ("G2", ["G3", "D4", "A4", "B4", "D4", "E4", "A4", "B4"]),
        ("A2", ["A3", "E4", "A4", "B4", "E4", "F#4", "A4", "E4"]),
        # Phrase A' (bars 4-7): Flowing water
        ("D3", ["D4", "F#4", "A4", "D5", "A4", "F#4", "E5", "D5"]),
        ("E3", ["E4", "B4", "D5", "E5", "B4", "A4", "D5", "B4"]),
        ("G2", ["G3", "D4", "B4", "A4", "F#4", "E4", "D4", "E4"]),
        ("D3", ["D4", "A4", "D5", "F#5", "A5", "F#5", "D5", "A4"]),
        # Phrase B (bars 8-11): Soaring mountain pavilion
        ("B2", ["B3", "F#4", "D5", "E5", "F#5", "E5", "D5", "B4"]),
        ("F#2", ["F#3", "D4", "A4", "B4", "D5", "A4", "F#4", "D4"]),
        ("G2", ["G3", "D4", "B4", "D5", "E5", "D5", "B4", "A4"]),
        ("A2", ["A3", "E4", "B4", "D5", "E5", "B4", "A4", "E4"]),
        # Phrase A'' (bars 12-15): Graceful return to Mishui calm
        ("D3", ["D4", "A4", "F#5", "E5", "D5", "A4", "B4", "D5"]),
        ("B2", ["B3", "F#4", "D5", "B4", "A4", "F#4", "E4", "F#4"]),
        ("G2", ["G3", "D4", "A4", "B4", "A4", "F#4", "E4", "D4"]),
        ("A2", ["A3", "E4", "A4", "D5", "E5", "B4", "A4", "E4"]),
    ]

    # 1. Guzheng flowing arpeggios + Ruan warm bass
    for bar_idx, (bass_note, arp) in enumerate(bar_chords):
        bar_t = bar_idx * 4.0 * beat_s
        # Warm Ruan bass on beat 1 and gentle fifth on beat 3
        bass_w = synth_pipa_ruan_note(note_to_freq(bass_note), 2.1 * beat_s, velocity=0.68, warmth=0.78, rng=rng)
        add_stereo_event(buf, bass_w, int(bar_t * SR_BGM), pan=-0.22)

        fifth_f = note_to_freq(bass_note) * 1.498  # musical fifth
        bass2_w = synth_pipa_ruan_note(fifth_f, 1.5 * beat_s, velocity=0.45, warmth=0.80, rng=rng)
        add_stereo_event(buf, bass2_w, int((bar_t + 2.0 * beat_s) * SR_BGM), pan=-0.16)

        # Guzheng eighth-note flowing arpeggio with subtle human rubato & dynamics
        for step_idx, n_name in enumerate(arp):
            jitter = rng.uniform(-0.008, 0.008)
            t_note = max(0.0, bar_t + step_idx * 0.5 * beat_s + jitter)
            vel = (0.64 if step_idx % 4 == 0 else (0.50 if step_idx % 2 == 0 else 0.40)) * rng.uniform(0.92, 1.06)
            freq = note_to_freq(n_name)
            pan = np.clip((math.log2(freq / 440.0)) * 0.28 + 0.05, -0.55, 0.55)
            gz = synth_guzheng_note(freq, 2.3 * beat_s, velocity=vel, brightness=0.52, vibrato=(step_idx == 0), rng=rng)
            add_stereo_event(buf, gz, int(t_note * SR_BGM), pan=float(pan))

        # Delicate bronze chime at major phrase starts (bars 0, 8)
        if bar_idx in (0, 8):
            ch = synth_chime(note_to_freq("D6" if bar_idx == 0 else "A5"), velocity=0.18)
            add_stereo_event(buf, ch, int(bar_t * SR_BGM), pan=0.38 if bar_idx == 0 else -0.35)

    # 2. Iconic Guzheng Pentatonic Glissando (刮奏) transitions into bars 0, 8, 12
    gliss_scales = [
        (7.25 * 4.0 * beat_s / 4.0, ["D4", "E4", "F#4", "A4", "B4", "D5", "E5", "F#5", "A5"]),  # end of bar 7 -> bar 8
        (15.35 * 4.0 * beat_s / 4.0, ["A4", "B4", "D5", "E5", "F#5", "A5", "B5", "D6"]),       # end of bar 15 -> loop bar 0
    ]
    # Actually place glissandos cleanly at bar 7 beat 3.25 and bar 15 beat 3.30
    for start_beat, notes in [
        (7 * 4.0 + 3.15, ["D4", "E4", "F#4", "A4", "B4", "D5", "E5", "F#5", "A5"]),
        (11 * 4.0 + 3.25, ["E4", "F#4", "A4", "B4", "D5", "E5", "F#5"]),
        (15 * 4.0 + 3.20, ["D4", "E4", "F#4", "A4", "B4", "D5", "E5", "F#5"]),
    ]:
        for k, nn in enumerate(notes):
            t_g = (start_beat + k * 0.095) * beat_s
            vel_g = 0.28 + 0.035 * k
            w_g = synth_guzheng_note(note_to_freq(nn), 1.6, velocity=vel_g, brightness=0.68, rng=rng)
            add_stereo_event(buf, w_g, int(t_g * SR_BGM), pan=-0.35 + 0.09 * k)

    # 3. Expressive Bamboo Flute (竹笛) Lyrical Xiangyun Melody
    # (start_beat, duration_beats, note_name, velocity)
    flute_melody: list[tuple[float, float, str, float]] = [
        # Phrase A (bars 0-3): Gentle evocative Xiangjiang opening
        (1.0, 1.5, "A4", 0.52), (2.5, 0.5, "B4", 0.50), (3.0, 1.0, "D5", 0.58),
        (4.0, 1.5, "F#5", 0.64), (5.5, 0.5, "E5", 0.56), (6.0, 2.0, "D5", 0.60),
        (8.0, 1.0, "B4", 0.54), (9.0, 1.0, "D5", 0.58), (10.0, 1.5, "E5", 0.62), (11.5, 0.5, "D5", 0.52),
        (12.0, 3.0, "A4", 0.56),
        # Phrase A' (bars 4-7): Rising & answering
        (16.5, 0.5, "A4", 0.52), (17.0, 1.0, "B4", 0.56), (18.0, 1.0, "D5", 0.60), (19.0, 1.0, "F#5", 0.64),
        (20.0, 1.5, "E5", 0.62), (21.5, 0.5, "D5", 0.55), (22.0, 1.5, "B4", 0.56), (23.5, 0.5, "A4", 0.50),
        (24.0, 1.5, "B4", 0.58), (25.5, 0.5, "D5", 0.56), (26.0, 1.0, "E5", 0.60), (27.0, 1.0, "F#5", 0.64),
        (28.0, 2.8, "D5", 0.62),
        # Phrase B (bars 8-11): High lyrical peak over Hunan misty hills
        (32.0, 1.5, "F#5", 0.66), (33.5, 0.5, "A5", 0.68), (34.0, 1.5, "F#5", 0.64), (35.5, 0.5, "E5", 0.58),
        (36.0, 1.5, "D5", 0.60), (37.5, 0.5, "E5", 0.58), (38.0, 2.0, "F#5", 0.64),
        (40.0, 1.0, "A5", 0.68), (41.0, 1.0, "F#5", 0.62), (42.0, 1.0, "E5", 0.58), (43.0, 1.0, "D5", 0.56),
        (44.0, 2.8, "E5", 0.60),
        # Phrase A'' (bars 12-15): Warm resolution back home
        (48.0, 1.5, "F#5", 0.62), (49.5, 0.5, "E5", 0.56), (50.0, 1.0, "D5", 0.60), (51.0, 1.0, "B4", 0.55),
        (52.0, 1.5, "A4", 0.56), (53.5, 0.5, "B4", 0.54), (54.0, 2.0, "D5", 0.60),
        (56.0, 1.0, "B4", 0.55), (57.0, 1.0, "A4", 0.54), (58.0, 1.5, "F#4", 0.52), (59.5, 0.5, "A4", 0.50),
        (60.0, 2.8, "D5", 0.58),
    ]

    prev_end = -10.0
    prev_f: float | None = None
    for st_b, dur_b, n_name, vel in flute_melody:
        freq = note_to_freq(n_name)
        use_prev = prev_f if abs(st_b - prev_end) < 0.15 else None
        fl = synth_zhudi_note(freq, dur_b * beat_s, velocity=vel, prev_freq=use_prev, rng=rng)
        add_stereo_event(buf, fl, int(st_b * beat_s * SR_BGM), pan=0.14)
        prev_end = st_b + dur_b
        prev_f = freq

    # 4. Lush Stereo Hall Reverb + Seamless Tail Folding
    wet_buf = apply_schroeder_stereo_reverb(buf, wet=0.28, room_scale=1.08)
    master = fold_seamless_loop(wet_buf, loop_samples, target_rms_db=-17.5, vocal_scoop=False)
    encode_bgm_mp3(master, out_mp3, bitrate="80k")


def generate_table_bgm(out_mp3: Path) -> None:
    """
    《湘亭对弈》 — 牌桌轻快典雅国风伴奏（G 宫五声调式 G-A-B-D-E）
    16 小节 @ 96 BPM = 40.000 秒整，轻弹古筝 + 琵琶 + 轻木鱼/碰铃 + 柔和竹笛点缀，
    人声频段适度避让，久听不累、绝不干扰出牌与动作语音播报。
    """
    print("[BGM] Synthesizing 《湘亭对弈》 (table_bgm.mp3)...")
    rng = np.random.default_rng(2026)
    bpm = 96.0
    beat_s = 60.0 / bpm  # 0.625s exact
    total_beats = 64.0   # 16 bars -> 40.000s exact
    loop_samples = int(round(total_beats * beat_s * SR_BGM))
    tail_samples = int(4.0 * SR_BGM)
    buf = np.zeros((loop_samples + tail_samples, 2), dtype=np.float64)

    # Light, airy G-pentatonic card-table progression (16 bars: A - B - A' - C)
    bar_harmony = [
        # A (bars 0-3): Crisp & playful teahouse rhythm
        ("G2", ["G3", "D4", "B4", "D4", "A4", "D4", "B4", "G4"]),
        ("E2", ["E3", "B3", "G4", "B3", "A4", "B3", "G4", "E4"]),
        ("C3", ["C4", "G4", "E4", "G4", "D5", "G4", "B4", "G4"]),
        ("D3", ["D4", "A4", "G4", "A4", "B4", "A4", "E4", "D4"]),
        # B (bars 4-7): Nimble conversation
        ("G2", ["G3", "D4", "B4", "E5", "D5", "B4", "A4", "G4"]),
        ("B2", ["B3", "D4", "A4", "B4", "D5", "A4", "G4", "D4"]),
        ("E2", ["E3", "B3", "G4", "A4", "B4", "A4", "G4", "E4"]),
        ("D3", ["D4", "A4", "B4", "A4", "G4", "E4", "D4", "A3"]),
        # A' (bars 8-11): Warm variation
        ("G2", ["G3", "D4", "B4", "D5", "A4", "D4", "B4", "G4"]),
        ("C3", ["C4", "G4", "E5", "D5", "B4", "G4", "A4", "G4"]),
        ("E2", ["E3", "B3", "G4", "B4", "D5", "B4", "A4", "G4"]),
        ("D3", ["D4", "A4", "E5", "D5", "B4", "A4", "G4", "E4"]),
        # C (bars 12-15): Relaxed resolving cadence
        ("C3", ["C4", "G4", "A4", "B4", "D5", "B4", "A4", "G4"]),
        ("G2", ["G3", "D4", "B4", "A4", "G4", "E4", "D4", "G4"]),
        ("A2", ["A3", "E4", "B4", "A4", "G4", "E4", "D4", "E4"]),
        ("D3", ["D4", "A4", "G4", "A4", "B4", "A4", "G4", "D4"]),
    ]

    for bar_idx, (bass, pattern) in enumerate(bar_harmony):
        bar_t = bar_idx * 4.0 * beat_s

        # Soft Ruan pulse on beats 1 and 3
        b1 = synth_pipa_ruan_note(note_to_freq(bass), 1.6 * beat_s, velocity=0.55, warmth=0.82, rng=rng)
        add_stereo_event(buf, b1, int(bar_t * SR_BGM), pan=-0.20)
        b2 = synth_pipa_ruan_note(note_to_freq(bass) * 1.498, 1.1 * beat_s, velocity=0.38, warmth=0.82, rng=rng)
        add_stereo_event(buf, b2, int((bar_t + 2.0 * beat_s) * SR_BGM), pan=-0.12)

        # Light plucked Guzheng / Pipa interplay
        for step_idx, n_name in enumerate(pattern):
            t_note = max(0.0, bar_t + step_idx * 0.5 * beat_s + rng.uniform(-0.006, 0.006))
            freq = note_to_freq(n_name)
            vel = (0.52 if step_idx in (0, 4) else 0.36) * rng.uniform(0.93, 1.07)
            if step_idx % 2 == 0:
                w = synth_guzheng_note(freq, 1.6 * beat_s, velocity=vel, brightness=0.48, rng=rng)
                pan = 0.24
            else:
                w = synth_pipa_ruan_note(freq, 0.9 * beat_s, velocity=vel * 0.95, warmth=0.68, rng=rng)
                pan = -0.26
            add_stereo_event(buf, w, int(t_note * SR_BGM), pan=pan)

        # Gentle teahouse woodblock (木鱼) pulse: soft low knock on beat 2, crisp tap on beat 4 & 4.5 (every 2 bars)
        wb1 = synth_woodblock(freq=660.0, velocity=0.18)
        add_stereo_event(buf, wb1, int((bar_t + 1.0 * beat_s) * SR_BGM), pan=0.30)
        wb2 = synth_woodblock(freq=880.0, velocity=0.14)
        add_stereo_event(buf, wb2, int((bar_t + 3.0 * beat_s) * SR_BGM), pan=0.32)
        if bar_idx % 2 == 1:
            wb3 = synth_woodblock(freq=760.0, velocity=0.11)
            add_stereo_event(buf, wb3, int((bar_t + 3.5 * beat_s) * SR_BGM), pan=0.28)

        # Subtle chime accent at section starts
        if bar_idx in (0, 8):
            ch = synth_chime(note_to_freq("G5" if bar_idx == 0 else "D6"), velocity=0.13)
            add_stereo_event(buf, ch, int(bar_t * SR_BGM), pan=-0.32)

    # Light Guzheng top-voice melodic motif (plays gently across A and A', leaving air for speech!)
    gz_melody: list[tuple[float, float, str, float]] = [
        # Bars 0-3
        (0.0, 1.5, "B4", 0.56), (1.5, 0.5, "D5", 0.50), (2.0, 1.0, "E5", 0.58), (3.0, 1.0, "D5", 0.52),
        (4.0, 1.5, "B4", 0.54), (5.5, 0.5, "A4", 0.48), (6.0, 2.0, "G4", 0.52),
        (8.0, 1.0, "A4", 0.50), (9.0, 1.0, "B4", 0.54), (10.0, 1.5, "D5", 0.58), (11.5, 0.5, "B4", 0.48),
        (12.0, 2.5, "A4", 0.54),
        # Bars 4-7
        (16.0, 1.0, "D5", 0.58), (17.0, 1.0, "E5", 0.60), (18.0, 1.0, "G5", 0.62), (19.0, 1.0, "E5", 0.54),
        (20.0, 1.5, "D5", 0.56), (21.5, 0.5, "B4", 0.50), (22.0, 2.0, "A4", 0.52),
        (24.0, 1.0, "B4", 0.54), (25.0, 1.0, "A4", 0.50), (26.0, 1.0, "G4", 0.52), (27.0, 1.0, "E4", 0.48),
        (28.0, 2.5, "D4", 0.50),
        # Bars 12-15
        (48.0, 1.5, "E5", 0.56), (49.5, 0.5, "D5", 0.50), (50.0, 1.0, "B4", 0.54), (51.0, 1.0, "A4", 0.50),
        (52.0, 1.5, "G4", 0.54), (53.5, 0.5, "A4", 0.50), (54.0, 2.0, "B4", 0.54),
        (56.0, 1.0, "A4", 0.52), (57.0, 1.0, "G4", 0.50), (58.0, 1.0, "E4", 0.48), (59.0, 1.0, "G4", 0.50),
        (60.0, 2.8, "A4", 0.52),
    ]
    for st_b, dur_b, n_name, vel in gz_melody:
        w = synth_guzheng_note(
            note_to_freq(n_name),
            max(1.2, dur_b * beat_s * 1.4),
            velocity=vel,
            brightness=0.58,
            vibrato=(dur_b >= 1.5),
            rng=rng,
        )
        add_stereo_event(buf, w, int(st_b * beat_s * SR_BGM), pan=0.06)

    # Gentle Bamboo Flute counter-melody in bars 8-12 (soft & airy so it never masks TTS)
    flute_accent: list[tuple[float, float, str, float]] = [
        (32.0, 1.5, "D5", 0.44), (33.5, 0.5, "E5", 0.42), (34.0, 2.0, "G5", 0.48),
        (36.0, 1.5, "E5", 0.46), (37.5, 0.5, "D5", 0.42), (38.0, 2.0, "B4", 0.44),
        (40.0, 1.0, "D5", 0.45), (41.0, 1.0, "B4", 0.42), (42.0, 1.5, "A4", 0.44), (43.5, 0.5, "G4", 0.40),
        (44.0, 2.8, "A4", 0.44),
    ]
    prev_end = -10.0
    prev_f: float | None = None
    for st_b, dur_b, n_name, vel in flute_accent:
        freq = note_to_freq(n_name)
        use_prev = prev_f if abs(st_b - prev_end) < 0.15 else None
        fl = synth_zhudi_note(freq, dur_b * beat_s, velocity=vel, prev_freq=use_prev, rng=rng)
        add_stereo_event(buf, fl, int(st_b * beat_s * SR_BGM), pan=-0.10)
        prev_end = st_b + dur_b
        prev_f = freq

    # Gentle Guzheng sweep into loop restart (bar 15 beat 3.35)
    for k, nn in enumerate(["G4", "A4", "B4", "D5", "E5", "G5"]):
        t_g = (15 * 4.0 + 3.35 + k * 0.09) * beat_s
        w_g = synth_guzheng_note(note_to_freq(nn), 1.3, velocity=0.22 + 0.03 * k, brightness=0.58, rng=rng)
        add_stereo_event(buf, w_g, int(t_g * SR_BGM), pan=-0.28 + 0.11 * k)

    wet_buf = apply_schroeder_stereo_reverb(buf, wet=0.22, room_scale=0.88)
    master = fold_seamless_loop(wet_buf, loop_samples, target_rms_db=-19.5, vocal_scoop=True)
    encode_bgm_mp3(master, out_mp3, bitrate="80k")


# ---------------------------------------------------------------------------
# Part 3: Manifest Generation & Self-Verification
# ---------------------------------------------------------------------------
def build_manifest_and_verify() -> None:
    print("[Verify] Probing all generated audio assets and writing manifest.json...")

    voice_packs_manifest: dict[str, Any] = {}
    default_voices_flat: dict[str, str] = {}
    total_voice_bytes = 0
    total_bgm_bytes = 0
    errors: list[str] = []

    for pack_id, meta in VOICE_PACKS.items():
        files_map: dict[str, str] = {}
        pack_bytes = 0
        durations: list[float] = []
        for key, _spoken, _label, category, *_rest in VOICE_ITEMS:
            fp = VOICE_ROOT / pack_id / f"{key}.mp3"
            rel = f"./audio/voice/{pack_id}/{key}.mp3"
            if not fp.exists() or fp.stat().st_size == 0:
                errors.append(f"Missing or empty voice file: {fp}")
                continue
            info = ffprobe_info(fp)
            dur = info["duration"]
            sz = info["size"]
            pack_bytes += sz
            durations.append(dur)
            # Sanity bounds
            if category == "tile" and not (0.28 <= dur <= 1.45):
                errors.append(f"Tile voice duration out of bounds: {pack_id}/{key} = {dur}s")
            elif category == "action" and not (0.22 <= dur <= 1.65):
                errors.append(f"Action voice duration out of bounds: {pack_id}/{key} = {dur}s")
            elif category == "chat" and not (0.90 <= dur <= 4.50):
                errors.append(f"Chat voice duration out of bounds: {pack_id}/{key} = {dur}s")
            if info["codec"] != "mp3":
                errors.append(f"Unexpected codec for {fp}: {info['codec']}")

            files_map[key] = rel
            if pack_id == "female":
                default_voices_flat[key] = rel

        total_voice_bytes += pack_bytes
        voice_packs_manifest[pack_id] = {
            "label": meta["label"],
            "engine": meta["voice"],
            "count": len(files_map),
            "sizeBytes": pack_bytes,
            "files": files_map,
        }
        print(
            f"  -> Voice pack '{pack_id}' ({meta['voice']}): {len(files_map)} files, "
            f"{pack_bytes / 1024:.1f} KB, duration min={min(durations):.2f}s max={max(durations):.2f}s"
        )

    bgm_specs = [
        ("lobby", "洣水雅韵", BGM_ROOT / "lobby_bgm.mp3", "./audio/bgm/lobby_bgm.mp3"),
        ("table", "湘亭对弈", BGM_ROOT / "table_bgm.mp3", "./audio/bgm/table_bgm.mp3"),
    ]
    bgm_manifest: dict[str, Any] = {}
    for bgm_key, title, fp, rel in bgm_specs:
        if not fp.exists() or fp.stat().st_size == 0:
            errors.append(f"Missing or empty BGM file: {fp}")
            continue
        info = ffprobe_info(fp)
        dur = info["duration"]
        sz = info["size"]
        total_bgm_bytes += sz
        if not (30.0 <= dur <= 52.0):
            errors.append(f"BGM duration out of bounds: {bgm_key} = {dur}s")
        if info["codec"] != "mp3":
            errors.append(f"Unexpected BGM codec for {bgm_key}: {info['codec']}")
        bgm_manifest[bgm_key] = {
            "title": title,
            "path": rel,
            "mime": "audio/mpeg",
            "duration": dur,
            "sizeBytes": sz,
            "loop": True,
        }
        print(f"  -> BGM '{bgm_key}' ({title}): {dur:.2f}s, {sz / 1024:.1f} KB, {info['sample_rate']}Hz {info['channels']}ch")

    manifest = {
        "version": 1,
        "format": "audio/mpeg",
        "defaultVoice": "female",
        "voices": default_voices_flat,
        "voicePacks": voice_packs_manifest,
        "bgm": bgm_manifest,
        "stats": {
            "voiceFileCount": sum(v["count"] for v in voice_packs_manifest.values()),
            "voiceTotalBytes": total_voice_bytes,
            "bgmFileCount": len(bgm_manifest),
            "bgmTotalBytes": total_bgm_bytes,
            "totalBytes": total_voice_bytes + total_bgm_bytes,
        },
    }

    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    total_kb = (total_voice_bytes + total_bgm_bytes) / 1024.0
    print(
        f"[Done] Audio manifest written to {MANIFEST_PATH}\n"
        f"       Voice total: {total_voice_bytes / 1024:.1f} KB | "
        f"BGM total: {total_bgm_bytes / 1024:.1f} KB | "
        f"Grand total: {total_kb:.1f} KB ({total_kb / 1024:.2f} MB)"
    )

    if errors:
        print("[ERROR] Verification failed with issues:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        sys.exit(1)


def main() -> None:
    os.makedirs(VOICE_ROOT, exist_ok=True)
    os.makedirs(BGM_ROOT, exist_ok=True)

    skip_voices = "--bgm-only" in sys.argv
    if not skip_voices:
        asyncio.run(generate_all_voices())
    generate_lobby_bgm(BGM_ROOT / "lobby_bgm.mp3")
    generate_table_bgm(BGM_ROOT / "table_bgm.mp3")
    build_manifest_and_verify()


if __name__ == "__main__":
    main()
