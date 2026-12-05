#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

COMMIT_MSG="${1:-chore: sync youxian-penghu ($(date -u '+%Y-%m-%d %H:%M:%S UTC'))}"
BRANCH="${GIT_BRANCH:-main}"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "[git-autosync] ERROR: $REPO_DIR is not a git repository." >&2
  exit 1
fi

echo "[git-autosync] Staging changes in $REPO_DIR..."
git add -A

if git diff --cached --quiet; then
  echo "[git-autosync] Working tree has no new changes to commit."
  if git rev-parse --verify HEAD >/dev/null 2>&1; then
    echo "[git-autosync] Pushing branch '$BRANCH' to origin..."
    git push -u origin "$BRANCH"
  fi
  exit 0
fi

# Security & hygiene pre-commit gate on staged file paths
STAGED_FILES="$(git diff --cached --name-only)"
FORBIDDEN_PATH_PATTERN='(^|/)(node_modules|deploy/keystore|\.git-credentials)(/|$)|(^|/)keystore\.properties$|packages/client/android/(app/)?build/|packages/client/android/\.gradle/|packages/client/android/local\.properties$|\.(jks|keystore|p12|pfx|apk|aab|db|db-wal|db-shm|sqlite|sqlite-wal|sqlite-shm)$'

BAD_PATHS="$(echo "$STAGED_FILES" | grep -E "$FORBIDDEN_PATH_PATTERN" || true)"
BAD_ENV="$(echo "$STAGED_FILES" | grep -E '(^|/)\.env($|\.)' | grep -vE '(^|/)\.env\.example$' || true)"

if [ -n "$BAD_PATHS" ] || [ -n "$BAD_ENV" ]; then
  echo "[git-autosync] BLOCKED: Forbidden sensitive or build artifact path detected in staged files:" >&2
  [ -n "$BAD_PATHS" ] && echo "$BAD_PATHS" >&2
  [ -n "$BAD_ENV" ] && echo "$BAD_ENV" >&2
  git reset -q
  exit 2
fi

# Scan added lines for plaintext GitHub tokens or private keys (skip this script itself)
ADDED_LINES="$(git diff --cached --unified=0 -- . ':(exclude)scripts/git-autosync.sh' | grep '^+' | grep -v '^+++' || true)"
SECRET_PATTERN='ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----'

if echo "$ADDED_LINES" | grep -E -q "$SECRET_PATTERN"; then
  echo "[git-autosync] BLOCKED: Potential plaintext token or private key detected in staged diff!" >&2
  git reset -q
  exit 3
fi

FILE_COUNT="$(echo "$STAGED_FILES" | wc -l | tr -d ' ')"
echo "[git-autosync] Security check passed ($FILE_COUNT staged files). Committing..."
git commit -m "$COMMIT_MSG"

echo "[git-autosync] Pushing '$BRANCH' to origin..."
git push -u origin "$BRANCH"
echo "[git-autosync] Sync complete."
