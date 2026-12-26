#!/usr/bin/env bash
set -euo pipefail

# Batch audit and prepare media files for browser playback in StreamMe.
# - Remuxes H.264/AAC files to MP4 (+faststart) without re-encoding.
# - Converts non-AAC audio (AC3, EAC3, DTS, TrueHD, etc.) to stereo AAC 192k.
# - Re-encodes non-H.264 video (e.g. HEVC) to H.264 using NVENC/VAAPI/CPU
#   unless --copy-video is set.
# - Extracts embedded text subtitles to sidecar .<lang>.srt files.
# - Extracts secondary embedded audio tracks to sidecar .<lang>.m4a files
#   (unless --no-extra-audio is set).
# - Writes atomically via temp files and verifies outputs with ffprobe.

SCRIPT_PATH="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/$(basename -- "${BASH_SOURCE[0]}")"

usage() {
  cat <<'EOF'
Usage: prepare-media.sh [OPTIONS] [DIR]

Recursively audits and converts video files in DIR (default: .) to
browser-friendly MP4 (H.264 + stereo AAC, +faststart) with optional sidecar
subtitle (.srt) and secondary audio (.m4a) extraction.

Options:
  -a, --audit              Read-only report (STATUS, VIDEO, AUDIO, SUBS, FILE)
  -n, --dry-run            Show planned actions without modifying any files
  -j, --jobs N             Parallel workers (default: 4; use 2 on HDD, 6-8 on SSD)
  -e, --encoder MODE       Video encoder for non-H.264 files: auto|nvenc|vaapi|cpu
                           (default: auto)
      --copy-video         Never re-encode video, even if not H.264
      --no-subs            Skip extracting embedded text subtitles
      --no-extra-audio     Skip extracting secondary embedded audio tracks (.m4a)
  -d, --delete-originals   Delete non-.mp4 originals only after verified conversion
  -h, --help               Show this help

Examples:
  ./scripts/prepare-media.sh --audit /path/to/Movies
  ./scripts/prepare-media.sh -j 6 /path/to/Movies
  ./scripts/prepare-media.sh --dry-run --delete-originals /path/to/Movies
  ./scripts/prepare-media.sh --copy-video --no-extra-audio /path/to/Movies
EOF
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Error: '$1' is required but not installed." >&2
    exit 1
  }
}

has_encoder() {
  local encoders
  encoders="$(ffmpeg -hide_banner -encoders 2>/dev/null || true)"
  grep -qE "[[:space:]]${1}[[:space:]]" <<< "$encoders"
}

detect_encoder() {
  case "$1" in
    cpu)   echo "libx264" ;;
    nvenc) echo "h264_nvenc" ;;
    vaapi) echo "h264_vaapi" ;;
    auto)
      if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi -L >/dev/null 2>&1 && has_encoder h264_nvenc; then
        echo "h264_nvenc"
      elif [[ -e /dev/dri/renderD128 ]] && has_encoder h264_vaapi; then
        echo "h264_vaapi"
      else
        echo "libx264"
      fi
      ;;
    *)
      echo "Error: invalid encoder '$1' (expected auto|nvenc|vaapi|cpu)" >&2
      exit 1
      ;;
  esac
}

normalize_lang() {
  local tag="${1,,}"
  tag="${tag%%[-_]*}"
  case "$tag" in
    ""|und)      echo "und" ;;
    eng|en)      echo "en" ;;
    hin|hi)      echo "hi" ;;
    tam|ta)      echo "ta" ;;
    tel|te)      echo "te" ;;
    mal|ml)      echo "ml" ;;
    kan|kn)      echo "kn" ;;
    ben|bn)      echo "bn" ;;
    mar|mr)      echo "mr" ;;
    pan|pa)      echo "pa" ;;
    urd|ur)      echo "ur" ;;
    spa|es)      echo "es" ;;
    fre|fra|fr)  echo "fr" ;;
    ger|deu|de)  echo "de" ;;
    ita|it)      echo "it" ;;
    por|pt)      echo "pt" ;;
    jpn|ja)      echo "ja" ;;
    kor|ko)      echo "ko" ;;
    chi|zho|zh)  echo "zh" ;;
    rus|ru)      echo "ru" ;;
    ara|ar)      echo "ar" ;;
    tur|tr)      echo "tr" ;;
    tha|th)      echo "th" ;;
    vie|vi)      echo "vi" ;;
    ind|id)      echo "id" ;;
    dut|nld|nl)  echo "nl" ;;
    pol|pl)      echo "pl" ;;
    swe|sv)      echo "sv" ;;
    nor|no)      echo "no" ;;
    dan|da)      echo "da" ;;
    fin|fi)      echo "fi" ;;
    *)           echo "$tag" ;;
  esac
}

probe_stream_field() {
  local file="$1" selector="$2" entry="$3"
  ffprobe -v error -select_streams "$selector" -show_entries "stream=${entry}" \
    -of default=nw=1:nk=1 "$file" 2>/dev/null | head -n 1 | tr -d '\r' || true
}

# Lists "<stream_index>:<codec>:<normalized_lang>" for every embedded text subtitle.
list_text_subtitles() {
  local file="$1" line idx codec lang
  while IFS= read -r line; do
    line="${line%$'\r'}"
    [[ -z "$line" ]] && continue
    IFS=, read -r idx codec lang <<< "$line"
    idx="${idx:-}"
    codec="${codec,,}"
    lang="$(normalize_lang "${lang:-}")"
    case "$codec" in
      subrip|ass|ssa|mov_text|webvtt)
        echo "${idx}:${codec}:${lang}"
        ;;
    esac
  done < <(ffprobe -v error -select_streams s \
    -show_entries stream=index,codec_name:stream_tags=language \
    -of csv=p=0 "$file" 2>/dev/null || true)
}

# Lists "<stream_index>:<codec>:<normalized_lang>" for every embedded audio stream.
list_audio_streams() {
  local file="$1" line idx codec lang
  while IFS= read -r line; do
    line="${line%$'\r'}"
    [[ -z "$line" ]] && continue
    IFS=, read -r idx codec lang <<< "$line"
    idx="${idx:-}"
    codec="${codec,,}"
    lang="$(normalize_lang "${lang:-}")"
    [[ -n "$idx" ]] && echo "${idx}:${codec}:${lang}"
  done < <(ffprobe -v error -select_streams a \
    -show_entries stream=index,codec_name:stream_tags=language \
    -of csv=p=0 "$file" 2>/dev/null || true)
}

TMP_FILE=""
cleanup_tmp() {
  if [[ -n "${TMP_FILE:-}" && -e "$TMP_FILE" ]]; then
    rm -f -- "$TMP_FILE"
  fi
}

run_ffmpeg_video() {
  local src="$1" tmp="$2" encoder="$3" do_copy_video="$4" acodec="$5"
  local -a cmd=(ffmpeg -nostdin -hide_banner -loglevel error -y)
  local -a v_args=()
  local -a a_args=()
  local -a map_args=(-map 0:v:0)

  if [[ "$do_copy_video" == "1" ]]; then
    v_args=(-c:v copy)
  else
    case "$encoder" in
      h264_nvenc)
        v_args=(-c:v h264_nvenc -cq 23 -preset p4 -pix_fmt yuv420p)
        ;;
      h264_vaapi)
        cmd+=(-vaapi_device /dev/dri/renderD128)
        v_args=(-vf 'format=nv12,hwupload' -c:v h264_vaapi -qp 23)
        ;;
      libx264)
        v_args=(-c:v libx264 -crf 22 -preset medium -pix_fmt yuv420p)
        ;;
    esac
  fi

  if [[ -n "$acodec" ]]; then
    map_args+=(-map 0:a:0)
    if [[ "$acodec" == "aac" ]]; then
      a_args=(-c:a copy)
    else
      a_args=(-c:a aac -ac 2 -b:a 192k)
    fi
  fi

  "${cmd[@]}" -i "$src" "${map_args[@]}" "${v_args[@]}" "${a_args[@]}" -movflags +faststart "$tmp"
}

run_ffmpeg_extra_audio() {
  local src="$1" idx="$2" acodec="$3" tmp="$4"
  local -a a_args=()
  if [[ "$acodec" == "aac" ]]; then
    a_args=(-c:a copy)
  else
    a_args=(-c:a aac -ac 2 -b:a 192k)
  fi
  ffmpeg -nostdin -hide_banner -loglevel error -y \
    -i "$src" -map "0:${idx}" -vn -sn -dn "${a_args[@]}" -movflags +faststart "$tmp"
}

worker() {
  trap cleanup_tmp EXIT INT TERM
  local f="$1"
  local stem="${f%.*}"
  local ext_lower="${f##*.}"
  ext_lower="${ext_lower,,}"
  local out="${stem}.mp4"
  local same_file=0
  [[ "$ext_lower" == "mp4" ]] && same_file=1 && out="$f"

  local vcodec acodec
  vcodec="$(probe_stream_field "$f" "v:0" "codec_name")"
  vcodec="${vcodec,,}"

  local -a audio_streams=()
  mapfile -t audio_streams < <(list_audio_streams "$f")
  local audio_count="${#audio_streams[@]}"
  acodec=""
  if [[ "$audio_count" -gt 0 ]]; then
    local a0="${audio_streams[0]}"
    a0="${a0#*:}"
    acodec="${a0%%:*}"
  fi

  if [[ -z "$vcodec" ]]; then
    printf "%-10s %-8s %-10s %-16s %s\n" "ERROR" "none" "${acodec:-none}" "-" "$f" >&2
    return 1
  fi

  # Plan embedded subtitle extractions (all text subtitles).
  local -a sub_streams=()
  mapfile -t sub_streams < <(list_text_subtitles "$f")
  local sub_count="${#sub_streams[@]}"
  local -a sub_plan=() # "<idx>:<label>:<out_path>"
  local sub_label="-"
  if [[ "$sub_count" -gt 0 ]]; then
    if [[ "$sub_count" -eq 1 ]]; then
      local s0="${sub_streams[0]}"
      local s0_rest="${s0#*:}"
      sub_label="${s0_rest%%:*}(${s0_rest#*:})"
    else
      sub_label="text(x${sub_count})"
    fi

    if [[ "$PM_NO_SUBS" == "0" ]]; then
      local -A sub_lang_seen=()
      local entry s_idx s_rest s_codec s_lang s_n s_out
      for entry in "${sub_streams[@]}"; do
        s_idx="${entry%%:*}"
        s_rest="${entry#*:}"
        s_codec="${s_rest%%:*}"
        s_lang="${s_rest#*:}"
        s_n=$(( ${sub_lang_seen[$s_lang]:-0} + 1 ))
        sub_lang_seen[$s_lang]=$s_n

        if [[ "$sub_count" -eq 1 && "$s_lang" == "und" ]]; then
          s_out="${stem}.srt"
        elif [[ "$s_n" -eq 1 ]]; then
          s_out="${stem}.${s_lang}.srt"
        else
          s_out="${stem}.${s_lang}.${s_n}.srt"
        fi

        if [[ ! -f "$s_out" ]]; then
          sub_plan+=("${s_idx}:${s_codec}(${s_lang}):${s_out}")
        fi
      done
    fi
  fi

  # Plan secondary embedded audio extractions (streams a:1, a:2, ...).
  local -a audio_plan=() # "<idx>:<acodec>:<lang>:<out_path>"
  local audio_label="${acodec:-none}"
  if [[ "$audio_count" -gt 1 ]]; then
    audio_label="${acodec:-none}(x${audio_count})"
    if [[ "$PM_NO_EXTRA_AUDIO" == "0" ]]; then
      local -A audio_lang_seen=()
      local i entry a_idx a_rest a_codec a_lang a_n a_out
      for ((i = 1; i < audio_count; i++)); do
        entry="${audio_streams[$i]}"
        a_idx="${entry%%:*}"
        a_rest="${entry#*:}"
        a_codec="${a_rest%%:*}"
        a_lang="${a_rest#*:}"
        a_n=$(( ${audio_lang_seen[$a_lang]:-0} + 1 ))
        audio_lang_seen[$a_lang]=$a_n

        if [[ "$a_n" -eq 1 ]]; then
          a_out="${stem}.${a_lang}.m4a"
        else
          a_out="${stem}.${a_lang}.${a_n}.m4a"
        fi

        if [[ ! -f "$a_out" ]]; then
          audio_plan+=("${a_idx}:${a_codec}:${a_lang}:${a_out}")
        fi
      done
    fi
  fi

  local need_subs=0
  local need_extra_audio=0
  [[ "${#sub_plan[@]}" -gt 0 ]] && need_subs=1
  [[ "${#audio_plan[@]}" -gt 0 ]] && need_extra_audio=1

  local need_video_encode=0
  local need_audio_convert=0
  local need_remux=0
  local skip_media=0
  local status="READY"

  if [[ "$same_file" == "0" && -f "$out" ]]; then
    skip_media=1
    status="SKIP"
  else
    [[ "$vcodec" != "h264" && "$PM_COPY_VIDEO" == "0" ]] && need_video_encode=1
    [[ -n "$acodec" && "$acodec" != "aac" ]] && need_audio_convert=1
    [[ "$same_file" == "0" ]] && need_remux=1

    if [[ "$need_video_encode" == "1" ]]; then
      status="ENCODE"
    elif [[ "$need_audio_convert" == "1" ]]; then
      status="FIX_AUDIO"
    elif [[ "$need_remux" == "1" ]]; then
      status="REMUX"
    elif [[ "$need_subs" == "1" || "$need_extra_audio" == "1" ]]; then
      status="EXTRACTS"
    fi
  fi

  if [[ "$PM_MODE" == "audit" ]]; then
    printf "%-10s %-8s %-10s %-16s %s\n" "$status" "$vcodec" "$audio_label" "$sub_label" "$f"
    return 0
  fi

  if [[ "$status" == "READY" ]]; then
    echo "READY: $f"
    return 0
  fi

  if [[ "$status" == "SKIP" && "$need_subs" == "0" && "$need_extra_audio" == "0" ]]; then
    echo "SKIP (mp4 exists): $f"
    return 0
  fi

  if [[ "$PM_DRY_RUN" == "1" ]]; then
    echo "[dry-run] $status | video=$vcodec audio=$audio_label subs=$sub_label | extract_subs=${#sub_plan[@]} extract_audio=${#audio_plan[@]} | $f"
    return 0
  fi

  # Extract subtitles and secondary audio BEFORE in-place overwrite or deleting original.
  if [[ "$need_subs" == "1" ]]; then
    local plan s_idx s_lbl s_out s_tmp
    for plan in "${sub_plan[@]}"; do
      s_idx="${plan%%:*}"
      plan="${plan#*:}"
      s_lbl="${plan%%:*}"
      s_out="${plan#*:}"
      s_tmp="${s_out}.tmp"
      TMP_FILE="$s_tmp"
      echo "Extracting subtitle ($s_lbl): $s_out"
      if ffmpeg -nostdin -hide_banner -loglevel error -y -i "$f" -map "0:${s_idx}" -f srt "$s_tmp" && [[ -s "$s_tmp" ]]; then
        mv -f -- "$s_tmp" "$s_out"
      else
        rm -f -- "$s_tmp"
        echo "Warning: failed to extract subtitle $s_lbl from $f" >&2
      fi
      TMP_FILE=""
    done
  fi

  if [[ "$need_extra_audio" == "1" ]]; then
    local plan a_idx a_codec a_lang a_out a_tmp out_acodec
    for plan in "${audio_plan[@]}"; do
      a_idx="${plan%%:*}"
      plan="${plan#*:}"
      a_codec="${plan%%:*}"
      plan="${plan#*:}"
      a_lang="${plan%%:*}"
      a_out="${plan#*:}"
      a_tmp="${a_out}.tmp.m4a"
      TMP_FILE="$a_tmp"
      echo "Extracting extra audio ($a_codec/$a_lang -> m4a): $a_out"
      if run_ffmpeg_extra_audio "$f" "$a_idx" "$a_codec" "$a_tmp"; then
        out_acodec="$(probe_stream_field "$a_tmp" "a:0" "codec_name")"
        if [[ -s "$a_tmp" && -n "$out_acodec" ]]; then
          mv -f -- "$a_tmp" "$a_out"
        else
          rm -f -- "$a_tmp"
          echo "Warning: extra audio verification failed for $a_out" >&2
        fi
      else
        rm -f -- "$a_tmp"
        echo "Warning: failed to extract extra audio ($a_lang) from $f" >&2
      fi
      TMP_FILE=""
    done
  fi

  if [[ "$skip_media" == "1" || ( "$need_video_encode" == "0" && "$need_audio_convert" == "0" && "$need_remux" == "0" ) ]]; then
    [[ "$skip_media" == "1" ]] && echo "SKIP media (mp4 exists): $f"
    return 0
  fi

  local tmp="${out}.tmp.mp4"
  TMP_FILE="$tmp"
  local do_copy_video=1
  [[ "$need_video_encode" == "1" ]] && do_copy_video=0

  local active_encoder="$PM_RESOLVED_ENCODER"
  if [[ "$do_copy_video" == "1" ]]; then
    if [[ "$need_audio_convert" == "1" ]]; then
      echo "Converting audio ($acodec -> aac): $f"
    else
      echo "Remuxing ($vcodec + ${acodec:-none} -> mp4): $f"
    fi
  else
    echo "Encoding video ($vcodec -> h264 via $active_encoder, audio ${acodec:-none}): $f"
  fi

  if ! run_ffmpeg_video "$f" "$tmp" "$active_encoder" "$do_copy_video" "$acodec"; then
    if [[ "$do_copy_video" == "0" && "$PM_ENCODER" == "auto" && "$active_encoder" != "libx264" ]]; then
      echo "Warning: $active_encoder failed for '$f', retrying with libx264..." >&2
      rm -f -- "$tmp"
      run_ffmpeg_video "$f" "$tmp" "libx264" 0 "$acodec"
    else
      rm -f -- "$tmp"
      TMP_FILE=""
      echo "Error: conversion failed for $f" >&2
      return 1
    fi
  fi

  # Verify the temporary output is non-empty and has a readable video stream.
  local out_vcodec
  out_vcodec="$(probe_stream_field "$tmp" "v:0" "codec_name")"
  if [[ ! -s "$tmp" || -z "$out_vcodec" ]]; then
    rm -f -- "$tmp"
    TMP_FILE=""
    echo "Error: output verification failed for $f" >&2
    return 1
  fi

  mv -f -- "$tmp" "$out"
  TMP_FILE=""
  echo "Done: $out"

  if [[ "$PM_DELETE_ORIGINALS" == "1" && "$same_file" == "0" ]]; then
    rm -f -- "$f"
    echo "Removed original: $f"
  fi
}

if [[ "${1:-}" == "--_worker" ]]; then
  shift
  worker "$1"
  exit $?
fi

MODE="convert"
DRY_RUN=0
JOBS=4
ENCODER="auto"
COPY_VIDEO=0
NO_SUBS=0
NO_EXTRA_AUDIO=0
DELETE_ORIGINALS=0
TARGET_DIR="."
DIR_SET=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    -a|--audit)
      MODE="audit"
      shift
      ;;
    -n|--dry-run)
      DRY_RUN=1
      shift
      ;;
    -j|--jobs)
      [[ $# -ge 2 ]] || { echo "Error: --jobs requires a number." >&2; exit 1; }
      JOBS="$2"
      shift 2
      ;;
    --jobs=*)
      JOBS="${1#*=}"
      shift
      ;;
    -e|--encoder)
      [[ $# -ge 2 ]] || { echo "Error: --encoder requires a value." >&2; exit 1; }
      ENCODER="$2"
      shift 2
      ;;
    --encoder=*)
      ENCODER="${1#*=}"
      shift
      ;;
    --copy-video)
      COPY_VIDEO=1
      shift
      ;;
    --no-subs)
      NO_SUBS=1
      shift
      ;;
    --no-extra-audio)
      NO_EXTRA_AUDIO=1
      shift
      ;;
    -d|--delete-originals)
      DELETE_ORIGINALS=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --)
      shift
      if [[ $# -gt 0 ]]; then
        TARGET_DIR="$1"
        DIR_SET=1
        shift
      fi
      ;;
    -*)
      echo "Error: unknown option '$1'. Use --help for usage." >&2
      exit 1
      ;;
    *)
      if [[ "$DIR_SET" == "1" ]]; then
        echo "Error: only one directory argument is supported." >&2
        exit 1
      fi
      TARGET_DIR="$1"
      DIR_SET=1
      shift
      ;;
  esac
done

[[ "$JOBS" =~ ^[1-9][0-9]*$ ]] || { echo "Error: --jobs must be a positive integer." >&2; exit 1; }
[[ -d "$TARGET_DIR" ]] || { echo "Error: directory not found: $TARGET_DIR" >&2; exit 1; }

require_cmd ffmpeg
require_cmd ffprobe

RESOLVED_ENCODER="$(detect_encoder "$ENCODER")"

export PM_MODE="$MODE"
export PM_DRY_RUN="$DRY_RUN"
export PM_ENCODER="$ENCODER"
export PM_RESOLVED_ENCODER="$RESOLVED_ENCODER"
export PM_COPY_VIDEO="$COPY_VIDEO"
export PM_NO_SUBS="$NO_SUBS"
export PM_NO_EXTRA_AUDIO="$NO_EXTRA_AUDIO"
export PM_DELETE_ORIGINALS="$DELETE_ORIGINALS"

if [[ "$MODE" == "audit" ]]; then
  printf "%-10s %-8s %-10s %-16s %s\n" "STATUS" "VIDEO" "AUDIO" "SUBS" "FILE"
  printf "%-10s %-8s %-10s %-16s %s\n" "----------" "--------" "----------" "----------------" "----"
  find "$TARGET_DIR" -type f \
    \( -iname '*.mkv' -o -iname '*.mp4' -o -iname '*.m4v' -o -iname '*.mov' -o -iname '*.webm' -o -iname '*.avi' \) \
    ! -iname '*.tmp.mp4' -print0 | sort -z | xargs -0 -r -n 1 "$SCRIPT_PATH" --_worker
else
  if [[ "$COPY_VIDEO" == "0" ]]; then
    echo "Video encoder for non-H.264 files: $RESOLVED_ENCODER (jobs: $JOBS)"
  else
    echo "Video copy-only mode enabled (jobs: $JOBS)"
  fi
  find "$TARGET_DIR" -type f \
    \( -iname '*.mkv' -o -iname '*.mp4' -o -iname '*.m4v' -o -iname '*.mov' -o -iname '*.webm' -o -iname '*.avi' \) \
    ! -iname '*.tmp.mp4' -print0 | sort -z | xargs -0 -r -n 1 -P "$JOBS" "$SCRIPT_PATH" --_worker
fi
