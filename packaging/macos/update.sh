#!/bin/bash
set -eu
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
umask 077
parent=$1 app=$2 dmg=$3 digest=$4 db=$5
export MQDESK_DATA_DIR="${db%/*}"
unset MQDESK_READY_FILE
work=$(mktemp -d "${app%/*}/.mqdesk-update.XXXXXXXX")
old="$work/previous.app"
mount="$work/image"
mounted=false
launched=false
export MQDESK_UPDATE_ERROR="Check System Settings → Privacy & Security or install manually from GitHub Releases."

idle() {
  ! lsof -t "$db" >/dev/null 2>&1 && ! lsof -t "$app/Contents/MacOS/MQDesk" >/dev/null 2>&1
}

recoveryFailed() {
  osascript -e 'display alert "MQDesk recovery incomplete" message (system attribute "MQDESK_RECOVERY")'
}

finish() {
  result=$?
  # Keep the backup directory and report its location if recovery itself fails.
  export MQDESK_RECOVERY="$work"
  trap recoveryFailed EXIT
  if $mounted; then hdiutil detach "$mount" || exit 1; fi
  if [[ $result != 0 ]]; then
    if [[ -d $old ]]; then
      idle || exit 1
      if $launched; then
        restore=$(mktemp "$db.restore.XXXXXXXX")
        cp "$db.pre-update" "$restore"
        rm -f "$db-wal" "$db-shm"
        mv -f "$restore" "$db"
      fi
      if [[ -e $app ]]; then mv "$app" "$work/failed.app"; fi
      mv "$old" "$app"
    fi
    if idle; then "$app/Contents/MacOS/MQDesk" & fi
    osascript -e 'display alert "MQDesk update failed" message (system attribute "MQDESK_UPDATE_ERROR")' || true
  else
    rm -f "$dmg"
  fi
  rm -rf "$work"
  trap - EXIT
  exit "$result"
}
trap finish EXIT
for ((i=0; i<300; i++)); do
  kill -0 "$parent" 2>/dev/null || break
  sleep 0.2
done
if kill -0 "$parent" 2>/dev/null; then exit 1; fi
[[ -f $db.pre-update ]] || exit 1
# Verify the private copy that will be mounted, after the desktop has exited.
cp "$dmg" "$work/update.dmg"
hash=$(shasum -a 256 < "$work/update.dmg")
[[ ${hash%% *} == "$digest" ]] || exit 1
mkdir "$mount"
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mount" "$work/update.dmg"
mounted=true
ditto "$mount/MQDesk.app" "$work/new.app"
hdiutil detach "$mount"
mounted=false
codesign --verify --strict "$work/new.app"
[[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$work/new.app/Contents/Info.plist") == com.github.andyxqq.mqdesk ]] || exit 1
[[ -x $work/new.app/Contents/MacOS/MQDesk ]] || exit 1
if ! idle; then
  MQDESK_UPDATE_ERROR="MQDesk or its database is in use. Quit other MQDesk instances, including previews, and retry."
  exit 1
fi
mv "$app" "$old"
mv "$work/new.app" "$app"
launched=true
MQDESK_READY_FILE="$work/ready" "$app/Contents/MacOS/MQDesk" &
child=$!
for ((i=0; i<300; i++)); do
  if [[ -s $work/ready ]]; then exit 0; fi
  kill -0 "$child" 2>/dev/null || exit 1
  sleep 0.2
done
kill -KILL "$child" || true
wait "$child" || true
exit 1
