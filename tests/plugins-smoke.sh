#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export XDG_DATA_HOME="$tmp/data" DESKTOP_BASELINE=0 ONCE=1 SIZE=1024x768 SHARING=1
export PLUGIN_FIXTURE="$tmp"
export DESKTOP_FAVORITES="['foot.desktop']"
for id in broken widget missing; do
    mkdir "$tmp/$id"
    cat >"$tmp/$id/plugin.json" <<EOF
{"id":"$id","name":"$id","version":"1","api":1,"entry":"index.tsx",
 "contributes":["panel","quick-settings"],"permissions":["native"]}
EOF
    echo 'export default {api:1,face:{render(){throw Error("isolated render failure")}}}' >"$tmp/$id/index.tsx"
done
echo 'throw Error("isolated import failure")' >"$tmp/broken/index.tsx"
sed -i 's/"api":1/"api":1,"requires":["missing-feature"]/' "$tmp/missing/plugin.json"
mkdir "$tmp/good"
cat >"$tmp/good/plugin.json" <<'EOF'
{"id":"good","name":"Good","version":"1","api":1,"entry":"widget.json",
 "contributes":["panel","quick-settings","actions"],"permissions":["clipboard.write"]}
EOF
echo '{"face":"OK","sheet":"Healthy","actions":{"copy":{"type":"copy","text":"plugin works"}}}' >"$tmp/good/widget.json"
result=$(tests/headless.sh desktop/desktop.tsx tests/plugins.drive 11)
echo "$result"
dir=${result##* }
grep -q 'isolated render failure' "$dir/report"
grep -q 'isolated import failure' "$dir/report"
grep -q 'missing-feature' "$dir/report"
grep -q 'plugin works' "$dir/selection"
grep -q 'good.*disabled' "$dir/end"
grep -q 'screenshot.*disabled' "$dir/end"
grep -q 'settings passed' "$dir/gui"
test "$(grep -c '^\[plugin:broken\]' "$dir/log")" = 1
test "$(grep -c '^\[plugin:widget\]' "$dir/log")" = 1
! grep -q 'desktop.tsx failed' "$dir/log"
