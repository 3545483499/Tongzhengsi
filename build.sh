#!/bin/zsh
# 构建独立、无需服务器的 Mac 应用。仅需要 Apple Command Line Tools。
set -euo pipefail
cd "${0:A:h}"
flags=(-O)
case "${1:-}" in
    --debug) flags=(-Onone -D DEBUG) ;;
    '') ;;
    *) print -u2 '用法：./build.sh [--debug]'; exit 2 ;;
esac
[[ -f Web/index.html ]] || { print -u2 '缺少 Web/index.html'; exit 1; }
mkdir -p build
stage=$(mktemp -d build/.staging.XXXXXX)
trap 'rm -rf -- "$stage"' EXIT
bundle="$stage/通政司.app"
contents="$bundle/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
plutil -lint -s Native/Info.plist
cp Native/Info.plist "$contents/Info.plist"
cp LICENSE "$contents/Resources/License.txt"
[[ ! -f AppIcon.icns ]] || cp AppIcon.icns "$contents/Resources/"
COPYFILE_DISABLE=1 /bin/cp -R Web "$contents/Resources/"
find "$contents/Resources/Web" -name '.DS_Store' -delete
xcrun --sdk macosx swiftc -swift-version 5 -target arm64-apple-macos13.0 \
    -file-prefix-map "$PWD"=. "${flags[@]}" Native/*.swift -o "$contents/MacOS/Tongzhengsi"
xattr -cr "$bundle"
codesign --force --sign - --timestamp=none "$bundle"
codesign --verify --strict "$bundle"
if [[ -e build/通政司.app ]]; then
    mv build/通政司.app "$stage/previous.app"
fi
if ! mv "$bundle" build/; then
    [[ ! -d "$stage/previous.app" ]] || mv "$stage/previous.app" build/通政司.app
    exit 1
fi
print "$PWD/build/通政司.app"
