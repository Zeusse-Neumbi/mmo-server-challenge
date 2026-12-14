#!/usr/bin/env bash
# host_prep.sh — host preparation & measurement hygiene for benchmarks (Step 01, §1.1)
#
# Modes:
#   --check [--soft]   Read-only inspection. Exit 0 if all optimal, 2 if any
#                      warning. --soft always exits 0 (for use in scripts on
#                      non-sudo hosts).
#   --apply            Save originals to /tmp/opencode/host_prep_saved.env
#                      (only if not already saved), then set performance
#                      governor, perf_event_paranoid=1, kptr_restrict=0 and
#                      socket sysctls. Uses sudo when not root.
#   --restore          Restore saved settings (or sensible defaults:
#                      powersave, perf_event_paranoid=4, kptr_restrict=1).
#
# Sysctl/governor changes are runtime-only and reset on reboot.

set -u
set -o pipefail

SAVED_ENV="/tmp/opencode/host_prep_saved.env"

# Desired socket targets (--apply sets the plan values; --check passes at
# or above the ops/tune-linux.sh minimums so either configuration is OK).
TARGET_RMEM_MAX=16777216
TARGET_WMEM_MAX=16777216
TARGET_BACKLOG=250000
APPLY_RMEM_MAX=134217728
APPLY_WMEM_MAX=134217728
APPLY_BACKLOG=250000
TARGET_NOFILE=100000

MODE=""
SOFT=0

usage() {
    cat <<EOF
Usage: $0 (--check [--soft] | --apply | --restore)

  --check          Read-only host inspection (exit 0 optimal / 2 warnings)
  --check --soft   Same inspection, always exits 0
  --apply          Apply benchmark host settings (sudo if not root)
  --restore        Restore settings saved by --apply (or defaults)
  --help, -h       Show this help
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --check) MODE="check" ;;
        --apply) MODE="apply" ;;
        --restore) MODE="restore" ;;
        --soft) SOFT=1 ;;
        --help|-h) usage; exit 0 ;;
        *) echo "unknown argument: $1" >&2; usage >&2; exit 64 ;;
    esac
    shift
done
[ -n "$MODE" ] || MODE="check"
if [ "$MODE" != "check" ] && [ "$SOFT" -eq 1 ]; then
    echo "--soft is only meaningful with --check" >&2
    exit 64
fi

# ---------- helpers ----------

read_file() { # read_file PATH -> prints content or empty, never fails
    [ -r "$1" ] && cat "$1" 2>/dev/null || true
}

sysctl_get() { # sysctl_get KEY
    local v=""
    v=$(sysctl -n "$1" 2>/dev/null || true)
    if [ -z "$v" ]; then
        v=$(read_file "/proc/sys/$(printf '%s' "$1" | tr '.' '/')")
    fi
    printf '%s' "$v" | tr -d ' \t\n\r'
}

is_ge() { # is_ge VALUE TARGET (integers; empty/non-numeric -> false)
    case "$1" in ''|*[!0-9-]*) return 1 ;; esac
    case "$2" in ''|*[!0-9-]*) return 1 ;; esac
    [ "$1" -ge "$2" ] 2>/dev/null
}

float_gt() { # float_gt VALUE THRESHOLD
    awk -v v="$1" -v t="$2" 'BEGIN { exit !(v > t) }' 2>/dev/null
}

# Resolve privilege escalation for --apply/--restore. Sets SUDO array.
SUDO=()
setup_sudo() {
    if [ "$(id -u)" -eq 0 ]; then
        SUDO=()
        return 0
    fi
    if ! command -v sudo >/dev/null 2>&1; then
        echo "ERROR: not root and 'sudo' not found; cannot apply host settings." >&2
        echo "Re-run with:  sudo bash research/bench/host_prep.sh --$MODE" >&2
        exit 1
    fi
    if sudo -n true 2>/dev/null; then
        SUDO=(sudo -n)
    elif [ -t 0 ] && [ -t 1 ]; then
        SUDO=(sudo)
    else
        echo "ERROR: not root and passwordless/interactive sudo is unavailable" >&2
        echo "(non-interactive shell). Cannot apply host settings." >&2
        echo "Re-run interactively with:  sudo bash research/bench/host_prep.sh --$MODE" >&2
        exit 1
    fi
}

save_originals() {
    if [ -f "$SAVED_ENV" ]; then
        echo "saved settings already exist at $SAVED_ENV (keeping originals)"
        return 0
    fi
    mkdir -p "$(dirname "$SAVED_ENV")" 2>/dev/null || {
        echo "ERROR: cannot create $(dirname "$SAVED_ENV")" >&2; exit 1
    }
    local gov="" g f i=0
    rm -f "$SAVED_ENV.tmp" || return 1
    for g in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do
        [ -e "$g" ] || continue
        i=$((i + 1))
        gov=$(read_file "$g")
        case "$gov" in *[!A-Za-z0-9_-]*|'') gov="powersave" ;; esac
        # shellcheck disable=SC2016
        printf 'SAVED_GOVERNOR_CPU%s=%s\n' "$i" "$gov" >> "$SAVED_ENV.tmp" || return 1
        if [ "$i" -eq 1 ]; then printf 'SAVED_GOVERNOR=%s\n' "$gov" >> "$SAVED_ENV.tmp" || return 1; fi
    done
    {
        printf 'SAVED_NO_TURBO=%s\n' "$(read_file /sys/devices/system/cpu/intel_pstate/no_turbo)"
        printf 'SAVED_PERF_EVENT_PARANOID=%s\n' "$(sysctl_get kernel.perf_event_paranoid)"
        printf 'SAVED_KPTR_RESTRICT=%s\n' "$(sysctl_get kernel.kptr_restrict)"
        printf 'SAVED_RMEM_MAX=%s\n' "$(sysctl_get net.core.rmem_max)"
        printf 'SAVED_WMEM_MAX=%s\n' "$(sysctl_get net.core.wmem_max)"
        printf 'SAVED_BACKLOG=%s\n' "$(sysctl_get net.core.netdev_max_backlog)"
    } >> "$SAVED_ENV.tmp" || return 1
    mv "$SAVED_ENV.tmp" "$SAVED_ENV" || return 1
    chmod 600 "$SAVED_ENV" 2>/dev/null || return 1
    echo "saved originals to $SAVED_ENV"
}

write_sysfs() { # write_sysfs VALUE PATH
    printf '%s\n' "$1" | "${SUDO[@]}" tee "$2" >/dev/null
}

# ---------- --check ----------

do_check() {
    local warnings=0 elevation_needed=0
    local rows_file
    rows_file=$(mktemp "${TMPDIR:-/tmp}/host_prep_rows.XXXXXX") || rows_file="/tmp/host_prep_rows.$$"
    : > "$rows_file"
    local warn_msgs_file="${rows_file}.warn"
    : > "$warn_msgs_file"

    # row STATUS LABEL VALUE
    row() {
        printf '%-6s | %-28s | %s\n' "$1" "$2" "$3" >> "$rows_file"
        if [ "$1" = "WARN" ]; then
            warnings=$((warnings + 1))
            printf '  - %s: %s\n' "$2" "$3" >> "$warn_msgs_file"
        fi
    }

    # Governor
    local gov_list="" gov_unique="" g gov st
    for g in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do
        [ -e "$g" ] || continue
        gov=$(read_file "$g")
        gov_list="${gov_list:+$gov_list}$(basename "$(dirname "$(dirname "$g")")")=$gov "
        case " $gov_unique " in *" $gov "*) ;; *) gov_unique="${gov_unique:+$gov_unique,}$gov" ;; esac
    done
    if [ -z "$gov_unique" ]; then
        row "INFO" "scaling_governor" "n/a (no cpufreq found)"
    elif [ "$gov_unique" = "performance" ]; then
        row "OK" "scaling_governor" "$gov_list"
    else
        row "WARN" "scaling_governor" "$gov_list (want: performance)"
        elevation_needed=1
    fi

    # Turbo (Intel pstate)
    local no_turbo
    no_turbo=$(read_file /sys/devices/system/cpu/intel_pstate/no_turbo)
    if [ -z "$no_turbo" ] && [ ! -e /sys/devices/system/cpu/intel_pstate/no_turbo ]; then
        row "INFO" "intel turbo (no_turbo)" "n/a (no intel_pstate)"
    elif [ "$no_turbo" = "0" ]; then
        row "OK" "intel turbo (no_turbo)" "0 (turbo enabled)"
    elif [ "$no_turbo" = "1" ]; then
        row "WARN" "intel turbo (no_turbo)" "1 (turbo DISABLED; want 0)"
        elevation_needed=1
    else
        row "INFO" "intel turbo (no_turbo)" "$no_turbo"
    fi

    # Thermals: any zone >= 75C warns; report the hottest zone.
    local max_mc=-1 max_desc="" z ztype ztemp mc
    local hot_list=""
    for z in /sys/class/thermal/thermal_zone*; do
        [ -e "$z/temp" ] || continue
        ztype=$(read_file "$z/type"); [ -n "$ztype" ] || ztype="?"
        ztemp=$(read_file "$z/temp")
        case "$ztemp" in ''|*[!0-9-]*) continue ;; esac
        [ "$ztemp" -gt 0 ] 2>/dev/null || continue
        mc=$ztemp
        if [ "$mc" -gt "$max_mc" ]; then
            max_mc=$mc; max_desc="$ztype $((mc / 1000)).$(( (mc % 1000) / 100 ))C"
        fi
        if [ "$mc" -ge 75000 ]; then
            hot_list="${hot_list:+$hot_list, }$ztype=$((mc / 1000))C"
        fi
    done
    if [ "$max_mc" -lt 0 ]; then
        row "INFO" "thermal (max zone)" "n/a (no valid thermal zones)"
    elif [ -n "$hot_list" ]; then
        row "WARN" "thermal (max zone)" "$max_desc [>=75C: $hot_list] (want <75C)"
    else
        row "OK" "thermal (max zone)" "$max_desc"
    fi

    # perf / kptr
    local paranoid kptr
    paranoid=$(sysctl_get kernel.perf_event_paranoid)
    if [ "$paranoid" = "-1" ] || { is_ge "$paranoid" 0 && [ "$paranoid" -le 1 ] 2>/dev/null; }; then
        row "OK" "perf_event_paranoid" "$paranoid (want <=1)"
    else
        row "WARN" "perf_event_paranoid" "${paranoid:-?} (want <=1 for HW counters)"
        elevation_needed=1
    fi
    kptr=$(sysctl_get kernel.kptr_restrict)
    if [ "$kptr" = "0" ]; then
        row "OK" "kptr_restrict" "0 (want 0)"
    else
        row "WARN" "kptr_restrict" "${kptr:-?} (want 0)"
        elevation_needed=1
    fi

    # Sockets + fd limit
    local rmem wmem backlog nofile
    rmem=$(sysctl_get net.core.rmem_max)
    wmem=$(sysctl_get net.core.wmem_max)
    backlog=$(sysctl_get net.core.netdev_max_backlog)
    nofile=$(ulimit -n 2>/dev/null || echo "?")

    if is_ge "$rmem" "$TARGET_RMEM_MAX"; then
        row "OK" "net.core.rmem_max" "$rmem"
    else
        row "WARN" "net.core.rmem_max" "${rmem:-?} (want >=$TARGET_RMEM_MAX)"
        elevation_needed=1
    fi
    if is_ge "$wmem" "$TARGET_WMEM_MAX"; then
        row "OK" "net.core.wmem_max" "$wmem"
    else
        row "WARN" "net.core.wmem_max" "${wmem:-?} (want >=$TARGET_WMEM_MAX)"
        elevation_needed=1
    fi
    if is_ge "$backlog" "$TARGET_BACKLOG"; then
        row "OK" "net.core.netdev_max_backlog" "$backlog"
    else
        row "WARN" "net.core.netdev_max_backlog" "${backlog:-?} (want >=$TARGET_BACKLOG)"
        elevation_needed=1
    fi
    if is_ge "$nofile" "$TARGET_NOFILE"; then
        row "OK" "ulimit -n (nofile)" "$nofile"
    else
        row "WARN" "ulimit -n (nofile)" "$nofile (want >=$TARGET_NOFILE; raise in your shell/systemd limits)"
    fi

    # 1-minute load average
    local load1
    load1=$(awk '{print $1}' /proc/loadavg 2>/dev/null || echo "?")
    if float_gt "$load1" "0.5"; then
        row "WARN" "loadavg (1 min)" "$load1 (warn if > 0.5; host busy — wait before A/B)"
    elif [ -n "$load1" ] && [ "$load1" != "?" ]; then
        row "OK" "loadavg (1 min)" "$load1"
    else
        row "INFO" "loadavg (1 min)" "n/a"
    fi

    # Summary table
    echo "Host preparation check"
    echo "======================"
    printf '%-6s | %-28s | %s\n' "STATUS" "CHECK" "VALUE"
    echo "-------+------------------------------+----------------------------------------"
    cat "$rows_file"
    echo "host: $(hostname 2>/dev/null || echo '?')  user: $(id -un 2>/dev/null || echo '?')  root: $([ "$(id -u)" -eq 0 ] && echo yes || echo no)"

    if [ "$warnings" -gt 0 ]; then
        echo
        echo "WARNINGS ($warnings):"
        cat "$warn_msgs_file"
        if [ "$elevation_needed" -eq 1 ]; then
            echo
            echo "To fix the elevated settings, run:"
            echo "  sudo bash research/bench/host_prep.sh --apply"
        fi
        rm -f "$rows_file" "$warn_msgs_file"
        if [ "$SOFT" -eq 1 ]; then
            echo "(--soft: exiting 0 despite $warnings warning(s))"
            exit 0
        fi
        exit 2
    fi
    rm -f "$rows_file" "$warn_msgs_file"
    echo "All checks optimal."
    exit 0
}

# ---------- --apply ----------

do_apply() {
    setup_sudo
    # Never change host settings without a committed rollback snapshot.
    save_originals || { echo "ERROR: could not save originals; refusing to apply settings" >&2; exit 1; }

    echo "applying performance governor..."
    local g ok=1
    for g in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do
        [ -e "$g" ] || continue
        write_sysfs "performance" "$g" || ok=0
    done

    echo "applying perf/socket sysctls..."
    if [ "${#SUDO[@]}" -gt 0 ]; then
        "${SUDO[@]}" true 2>/dev/null || true
    fi
    "${SUDO[@]}" sysctl -w \
        kernel.perf_event_paranoid=1 \
        kernel.kptr_restrict=0 \
        net.core.rmem_max="$APPLY_RMEM_MAX" \
        net.core.wmem_max="$APPLY_WMEM_MAX" \
        net.core.netdev_max_backlog="$APPLY_BACKLOG" || ok=0

    if [ "$ok" -eq 1 ]; then
        echo "applied. Verify with:  bash research/bench/host_prep.sh --check"
        if [ -O "$SAVED_ENV" ]; then
            echo "Restore originals with: bash research/bench/host_prep.sh --restore"
        else
            echo "Restore originals with: sudo bash research/bench/host_prep.sh --restore"
        fi
    else
        echo "ERROR: some settings could not be applied (see above)." >&2
        echo "Originals are saved in $SAVED_ENV for --restore." >&2
        exit 1
    fi
}

# ---------- --restore ----------

do_restore() {
    setup_sudo

    local gov="powersave" paranoid="4" kptr="1"
    local rmem="212992" wmem="212992" backlog="1000" no_turbo=""
    local saved_cpu_govs=()
    if [ -f "$SAVED_ENV" ]; then
        # Refuse state we do not own (e.g. pre-planted by another local
        # user in /tmp), and never source shell code from it: parse and
        # validate KEY=value lines only.
        if [ ! -O "$SAVED_ENV" ]; then
            echo "ERROR: saved settings at $SAVED_ENV are not owned by the effective user; refusing to restore from them" >&2
            exit 1
        fi
        echo "restoring saved settings from $SAVED_ENV"
        local _k _v _n
        while IFS='=' read -r _k _v || [ -n "$_k" ]; do
            case "$_k" in
                SAVED_GOVERNOR) case "$_v" in *[!A-Za-z0-9_-]*|'') ;; *) gov="$_v" ;; esac ;;
                SAVED_GOVERNOR_CPU[0-9]*)
                    _n="${_k#SAVED_GOVERNOR_CPU}"
                    case "$_v" in *[!A-Za-z0-9_-]*|'') ;; *) saved_cpu_govs[$_n]="$_v" ;; esac ;;
                SAVED_PERF_EVENT_PARANOID) case "$_v" in -1) paranoid="$_v" ;; *[!0-9]*|'') ;; *) paranoid="$_v" ;; esac ;;
                SAVED_KPTR_RESTRICT) case "$_v" in *[!0-9]*|'') ;; *) kptr="$_v" ;; esac ;;
                SAVED_RMEM_MAX) case "$_v" in *[!0-9]*|'') ;; *) rmem="$_v" ;; esac ;;
                SAVED_WMEM_MAX) case "$_v" in *[!0-9]*|'') ;; *) wmem="$_v" ;; esac ;;
                SAVED_BACKLOG) case "$_v" in *[!0-9]*|'') ;; *) backlog="$_v" ;; esac ;;
                SAVED_NO_TURBO) case "$_v" in *[!0-9]*|'') ;; *) no_turbo="$_v" ;; esac ;;
            esac
        done < "$SAVED_ENV"
    else
        echo "no saved settings at $SAVED_ENV; restoring sensible defaults" >&2
        echo "  (governor=$gov perf_event_paranoid=$paranoid kptr_restrict=$kptr" >&2
        echo "   rmem_max=$rmem wmem_max=$wmem netdev_max_backlog=$backlog)" >&2
    fi

    local ok=1 g i=0 per_cpu
    for g in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do
        [ -e "$g" ] || continue
        i=$((i + 1))
        per_cpu="${saved_cpu_govs[i]:-$gov}"
        write_sysfs "${per_cpu:-$gov}" "$g" || ok=0
    done

    if [ -e /sys/devices/system/cpu/intel_pstate/no_turbo ] && [ -n "$no_turbo" ]; then
        write_sysfs "$no_turbo" /sys/devices/system/cpu/intel_pstate/no_turbo || ok=0
    fi

    "${SUDO[@]}" sysctl -w \
        kernel.perf_event_paranoid="$paranoid" \
        kernel.kptr_restrict="$kptr" \
        net.core.rmem_max="$rmem" \
        net.core.wmem_max="$wmem" \
        net.core.netdev_max_backlog="$backlog" || ok=0

    if [ "$ok" -eq 1 ]; then
        # The snapshot may be root-owned (after `sudo --apply`); remove it
        # with the same privilege, and fail loudly if it survives.
        if [ -f "$SAVED_ENV" ]; then
            rm -f "$SAVED_ENV" 2>/dev/null || "${SUDO[@]}" rm -f "$SAVED_ENV" || ok=0
            if [ -e "$SAVED_ENV" ]; then
                echo "ERROR: could not remove saved settings at $SAVED_ENV" >&2
                exit 1
            fi
        fi
        echo "restored. (Settings are runtime-only and also reset on reboot.)"
    else
        echo "ERROR: some settings could not be restored (see above)." >&2
        exit 1
    fi
}

case "$MODE" in
    check) do_check ;;
    apply) do_apply ;;
    restore) do_restore ;;
esac
