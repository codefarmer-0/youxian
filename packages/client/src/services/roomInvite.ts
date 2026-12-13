/** Only accept a standalone code or one explicitly labelled in an invitation. */
export function parseRoomInvite(input: string): string | null {
  if (input.length > 1024) return null;
  const text = input.normalize('NFKC').trim();
  if (/^\d(?:[ \t-]?\d){5}$/.test(text)) return text.replace(/\D/g, '');
  if (/验证码|动态码|校验码/.test(text)) return null;

  const labels = [...text.matchAll(/(?:房间号|房号|房间)\s*(?:为|是)?\s*:?\s*(?=\d)/g)];
  if (labels.length !== 1) return null;
  const label = labels[0];
  const tail = text.slice(label.index! + label[0].length);
  const code = /^\d(?:[ \t-]?\d){5}/.exec(tail)?.[0];
  if (!code) return null;

  // Reject longer numbers, including spaced phone numbers. Allow counts such as “4人 16局”.
  const suffix = tail.slice(code.length);
  if (/^[\dA-Za-z]|^-\d/.test(suffix)) return null;
  if (/^[ \t]+\d/.test(suffix) && !/^[ \t]+\d{1,2}[人局轮]/.test(suffix)) return null;
  const remaining = text.slice(0, label.index) + '，' + suffix;
  if (/\d(?:[ \t-]?\d){5}/.test(remaining)) return null;
  return code.replace(/\D/g, '');
}
