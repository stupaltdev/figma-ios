#!/usr/bin/env bash
# Writes Config/Signing.xcconfig (not committed) so Xcode can sign FigPad for your own iPad
# with a free Apple ID. Run it once after cloning, from anywhere in the repo:
#
#   scripts/setup-signing.sh                 # find your team ID automatically
#   scripts/setup-signing.sh ABCDE12345      # or give it
#   scripts/setup-signing.sh ABCDE12345 com.yourname.FigPad   # and a different bundle ID
#
# Without a team ID it looks in two places:
#   1. The project file, if you picked a team in Xcode (Signing & Capabilities). The team is
#      moved into Signing.xcconfig and the project file is put back, so pulling updates
#      never conflicts with your signing settings.
#   2. The Apple Development certificate in your keychain, which Xcode creates the first
#      time it signs something with your Apple ID.
set -euo pipefail

cd "$(dirname "$0")/.."
project=FigPad.xcodeproj/project.pbxproj
output=Config/Signing.xcconfig
team="${1:-}"
bundle="${2:-}"

if [[ -z "$team" ]]; then
  team=$(sed -n 's/^[[:space:]]*DEVELOPMENT_TEAM = \([A-Z0-9]\{10\}\);/\1/p' "$project" | head -n 1)
  if [[ -n "$team" ]]; then
    echo "Found team $team in the project file; moving it to $output."
    perl -i -ne 'print unless /^\s*DEVELOPMENT_TEAM = /' "$project"
  fi
fi

if [[ -z "$team" ]] && command -v security >/dev/null; then
  team=$(security find-certificate -c "Apple Development" -p 2>/dev/null \
    | openssl x509 -noout -subject -nameopt multiline 2>/dev/null \
    | sed -n 's/^[[:space:]]*organizationalUnitName[[:space:]]*= \([A-Z0-9]\{10\}\)$/\1/p' | head -n 1) || true
  [[ -n "$team" ]] && echo "Found team $team in your Apple Development certificate."
fi

if [[ ! "$team" =~ ^[A-Z0-9]{10}$ ]]; then
  cat >&2 <<'HELP'
Couldn't find your team ID. Either:
  - Open FigPad.xcodeproj, select the FigPad target, open Signing & Capabilities, choose your
    Apple ID's "(Personal Team)" under Team, then run this script again; or
  - Run it with your team ID: scripts/setup-signing.sh ABCDE12345
HELP
  exit 1
fi

{
  echo "// Written by scripts/setup-signing.sh. Not committed."
  echo "DEVELOPMENT_TEAM = $team"
  if [[ -n "$bundle" ]]; then
    echo "PRODUCT_BUNDLE_IDENTIFIER = $bundle"
  fi
} > "$output"
echo "Wrote $output. Open FigPad.xcodeproj, pick your iPad as the destination and press Run."
