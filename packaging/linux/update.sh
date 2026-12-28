#!/bin/bash
set -eu
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset TAR_OPTIONS MQDESK_READY_FILE
parent=$1 exe=$2 package=$3 digest=$4 db=$5 portable=$6 releases=$7
dir=${exe%/*}
export MQDESK_DATA_DIR="${db%/*}"
for ((i=0; i<300; i++)); do
  kill -0 "$parent" 2>/dev/null || break
  sleep 0.2
done
if kill -0 "$parent" 2>/dev/null; then exit 1; fi

if [[ $portable == false ]]; then
  # Only the package transaction runs as root. Verify a root-owned copy so
  # replacing the cached download during authorization cannot change it.
  if ! pkexec /bin/sh -ec '
    export PATH=/usr/sbin:/usr/bin:/sbin:/bin
    tmp=$(mktemp -d /var/tmp/mqdesk.XXXXXXXX)
    trap "rm -rf $tmp" EXIT
    cat > "$tmp/mqdesk.deb"
    cd "$tmp"
    printf "%s  mqdesk.deb\n" "$1" | sha256sum -c -
    test "$(dpkg-deb -f mqdesk.deb Package)" = mqdesk
    test "$(dpkg-deb -f mqdesk.deb Architecture)" = amd64
    apt-get -y --no-remove install "$tmp/mqdesk.deb"
  ' mqdesk-install "$digest" < "$package"; then
    xdg-open "$releases" &
  else
    rm -f "$package"
  fi
  exec "$exe"
fi

work=$(mktemp -d "$dir/.mqdesk-update.XXXXXXXX")
files=(LICENSE THIRD_PARTY_NOTICES.md MQDesk.desktop MQDesk.png MQDesk)
changed=()
launched=false
idle() {
  if command -v fuser >/dev/null; then
    ! fuser "$db" "$exe" >/dev/null 2>&1
  fi
}
finish() {
  result=$?
  trap - EXIT
  if [[ $result != 0 ]]; then
    idle || exit 1
    for ((i=0; i<${#changed[@]}; i++)); do
      file=${changed[i]}
      if [[ -d $dir/$file || -L $dir/$file ]]; then exit 1; fi
      if [[ -f $work/$file.old ]]; then
        mv -f "$work/$file.old" "$dir/$file"
      else
        rm -f "$dir/$file"
      fi
    done
    if $launched; then
      restore=$(mktemp "$db.restore.XXXXXXXX")
      cp "$db.pre-update" "$restore"
      rm -f "$db-wal" "$db-shm"
      mv -f "$restore" "$db"
    fi
    "$exe" &
    xdg-open "$releases" &
  else
    rm -f "$package"
  fi
  rm -rf "$work"
  exit "$result"
}
trap finish EXIT
[[ -f $db.pre-update ]] || exit 1
cp "$package" "$work/update.tar.gz"
hash=$(sha256sum < "$work/update.tar.gz")
[[ ${hash%% *} == "$digest" ]] || exit 1
tar -xzf "$work/update.tar.gz" -C "$work"
idle || exit 1
for file in "${files[@]}"; do
  [[ -f $work/MQDesk/$file && ! -L $work/MQDesk/$file && ! -L $dir/$file && ! -d $dir/$file ]] || exit 1
  if [[ -e $dir/$file ]]; then cp -p "$dir/$file" "$work/$file.old"; fi
  mv -f "$work/MQDesk/$file" "$dir/$file"
  changed+=("$file")
done
launched=true
MQDESK_READY_FILE="$work/ready" "$exe" &
child=$!
for ((i=0; i<300; i++)); do
  if [[ -s $work/ready ]]; then exit 0; fi
  kill -0 "$child" 2>/dev/null || exit 1
  sleep 0.2
done
kill -KILL "$child" || true
wait "$child" || true
exit 1
