#!/bin/zsh
# Run from a checkout in a logged-in macOS desktop session. No personal workspace
# is opened. Only the debug app accepts --smoke-test and the private inbox switch.
set -euo pipefail
cd "${0:A:h:h}"
scratch=$(mktemp -d "${TMPDIR:-/tmp}/tzs-tests.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
node --test Tests/*.test.js | awk '/^not ok|^# tests |^# pass |^# fail |error:/{print}'
python3 -B -m unittest Tests.test_push
swiftc Native/Storage.swift Tests/ReadOnlyTests.swift -o "$scratch/readonly"
"$scratch/readonly"
swiftc Native/Storage.swift Native/PageStore.swift Tests/PageStoreTests.swift -o "$scratch/pages"
"$scratch/pages"
swiftc Native/Inbox.swift Tests/InboxTests.swift -o "$scratch/inbox"
"$scratch/inbox"
./build.sh --debug
app=build/通政司.app/Contents/MacOS/Tongzhengsi
for name in dashboard style-filter visual editor daily-page smart smart_performance lines_performance xy xy-large; do
    "$app" --smoke-test "$scratch/$name.png" "Tests/$name.js"
done
for name in auto report editor smart lines arrangement xy; do
    python3 -B "Tests/${name}_integration.py"
done
"$app" --smoke-test "$scratch/editor-export.png" Tests/editor_export.js --capture-export
test -s "$scratch/editor-export.export.png"
./build.sh
codesign --verify --deep --strict build/通政司.app
if grep -aq -- '--print-test-workspace' "$app"; then
    print -u2 '调试入口不应进入发行版'
    exit 1
fi
print '全部通过。正式构建已生成。'
