#!/bin/sh
# A stand-in for `ssh` in tests, probes and smokes of slice 122 (decision 1417): it ignores its arguments and connects its
# stdin and stdout to the unix socket in CLAUNES_FAKE_SSH_SOCKET, the way `ssh ... 'exec nc -U <socket>'` would.
# It starts no network connection, reads no key and never touches ~/.ssh.
PATH="$PATH:/usr/bin:/bin"
: "${CLAUNES_FAKE_SSH_SOCKET:?set CLAUNES_FAKE_SSH_SOCKET to the socket of a host in scratch}"
exec nc -U "$CLAUNES_FAKE_SSH_SOCKET"
