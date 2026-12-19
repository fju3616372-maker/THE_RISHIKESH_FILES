#!/usr/bin/env bash
set -euo pipefail

DRY_RUN=false
SKIP_AUDIT=false
SKIP_WRANGLER=false

for arg in "$@"; do
  case "$arg" in
    --dry-run)
      DRY_RUN=true
      ;;
    --skip-audit)
      SKIP_AUDIT=true
      ;;
    --skip-wrangler)
      SKIP_WRANGLER=true
      ;;
    -h|--help)
      cat << 'USAGE'
Usage: ./update.sh [options]

Options:
  --dry-run        Show outdated packages and planned updates without modifying files
  --skip-audit     Skip npm audit / npm audit fix
  --skip-wrangler  Skip wrangler deploy --dry-run check
  -h, --help       Show this help message
USAGE
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "Checking Node.js environment..."
if [ -s "${HOME}/.nvm/nvm.sh" ]; then
  export NVM_DIR="${HOME}/.nvm"
  # shellcheck source=/dev/null
  \. "${NVM_DIR}/nvm.sh"

  if [ -f .nvmrc ]; then
    nvm install
    nvm use
  fi
fi

echo "Using Node $(node -v) and npm $(npm -v)"

if [ "$DRY_RUN" = true ]; then
  echo "Checking outdated packages (dry run)..."
  npm outdated || true
  echo "Planned dependency upgrades:"
  npx --yes npm-check-updates
  exit 0
fi

echo "Current outdated packages:"
npm outdated || true

echo "Upgrading package.json dependencies to latest..."
npx --yes npm-check-updates -u

echo "Installing updated dependencies..."
npm install

if npm approve-scripts --help >/dev/null 2>&1; then
  npm approve-scripts --all || true
fi

if [ "$SKIP_AUDIT" = false ]; then
  echo "Running security audit and applying fixes..."
  npm audit fix || true
  npm audit
fi

echo "Running lint..."
npm run lint

echo "Running tests..."
npm test

echo "Running production build..."
npm run build

if [ "$SKIP_WRANGLER" = false ]; then
  echo "Running Wrangler deploy dry-run..."
  CI=true WRANGLER_HIDE_BANNER=true npx wrangler deploy --dry-run
fi

echo "Summary of changed files:"
git status -s || true

echo "Update complete. Review changes, commit, and push to main to deploy."
