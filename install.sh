#!/usr/bin/env bash
# ==============================================================================
# Rhystic Tracker — Linux Installer (AppImage primary, legacy tarball fallback)
# ==============================================================================
set -e

APP_NAME="Rhystic Tracker"
EXEC_NAME="rhystic-tracker"
ICON_NAME="rhystic-tracker"
REPO="Balthazzahr/Rhystic-Tracker"

INSTALL_DIR="$HOME/.local/bin"
DESKTOP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons/hicolor/512x512/apps"
APPIMAGE_NAME="$EXEC_NAME.AppImage"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || echo "")"
TEMP_DIR=""
INSTALL_MODE="appimage" # "appimage" | "legacy-binary"

cleanup() {
    if [ -n "$TEMP_DIR" ] && [ -d "$TEMP_DIR" ]; then
        rm -rf "$TEMP_DIR"
    fi
}
trap cleanup EXIT

echo "=== Installing $APP_NAME for $(whoami) ==="

# 1. Create standard XDG directories
mkdir -p "$INSTALL_DIR"
mkdir -p "$DESKTOP_DIR"
mkdir -p "$ICON_DIR"

DOWNLOAD_CMD=""
detect_download_cmd() {
    if [ -n "$DOWNLOAD_CMD" ]; then
        return 0
    fi
    if command -v curl >/dev/null 2>&1; then
        DOWNLOAD_CMD="curl"
    elif command -v wget >/dev/null 2>&1; then
        DOWNLOAD_CMD="wget"
    else
        echo "❌ Error: Neither 'curl' nor 'wget' was found on your system."
        exit 1
    fi
}

fetch_url() {
    local url="$1"
    local dest="$2"
    detect_download_cmd
    if [ "$DOWNLOAD_CMD" = "curl" ]; then
        curl -sSL "$url" -o "$dest"
    else
        wget -qO "$dest" "$url"
    fi
}

fetch_text() {
    local url="$1"
    detect_download_cmd
    if [ "$DOWNLOAD_CMD" = "curl" ]; then
        curl -s "$url"
    else
        wget -qO- "$url"
    fi
}

# 2. Locate a local AppImage, local binary, or download from GitHub Releases
BIN_SOURCE=""
APPIMAGE_SOURCE=""
if [ -n "$SCRIPT_DIR" ]; then
    if ls "$SCRIPT_DIR"/src-tauri/target/release/bundle/appimage/*.AppImage 1> /dev/null 2>&1; then
        APPIMAGE_SOURCE="$(ls "$SCRIPT_DIR"/src-tauri/target/release/bundle/appimage/*.AppImage | head -n 1)"
    elif [ -f "$SCRIPT_DIR/rhystic-tracker-linux-x86_64.AppImage" ]; then
        APPIMAGE_SOURCE="$SCRIPT_DIR/rhystic-tracker-linux-x86_64.AppImage"
    elif ls "$SCRIPT_DIR"/*.AppImage 1> /dev/null 2>&1; then
        APPIMAGE_SOURCE="$(ls "$SCRIPT_DIR"/*.AppImage | head -n 1)"
    elif [ -f "$SCRIPT_DIR/src-tauri/target/release/$EXEC_NAME" ]; then
        INSTALL_MODE="legacy-binary"
        BIN_SOURCE="$SCRIPT_DIR/src-tauri/target/release/$EXEC_NAME"
    elif [ -f "$SCRIPT_DIR/$EXEC_NAME" ]; then
        INSTALL_MODE="legacy-binary"
        BIN_SOURCE="$SCRIPT_DIR/$EXEC_NAME"
    elif [ -f "$SCRIPT_DIR/${EXEC_NAME}-x86_64-linux" ]; then
        INSTALL_MODE="legacy-binary"
        BIN_SOURCE="$SCRIPT_DIR/${EXEC_NAME}-x86_64-linux"
    elif [ -f "$SCRIPT_DIR/${EXEC_NAME}-aarch64-linux" ]; then
        INSTALL_MODE="legacy-binary"
        BIN_SOURCE="$SCRIPT_DIR/${EXEC_NAME}-aarch64-linux"
    fi
fi

if [ -z "$APPIMAGE_SOURCE" ] && [ -z "$BIN_SOURCE" ]; then
    echo "  -> No local build found. Fetching latest release from GitHub ($REPO)..."

    RELEASE_JSON="$(fetch_text "https://api.github.com/repos/$REPO/releases/latest")"
    APPIMAGE_URL="$(echo "$RELEASE_JSON" | grep -o 'https://github.com/'"$REPO"'/releases/download/[^"]*rhystic-tracker-linux-x86_64\.AppImage' | head -n 1 || true)"

    if [ -n "$APPIMAGE_URL" ]; then
        echo "  -> Downloading AppImage: $APPIMAGE_URL"
        TEMP_DIR=$(mktemp -d)
        fetch_url "$APPIMAGE_URL" "$TEMP_DIR/$APPIMAGE_NAME"
        APPIMAGE_SOURCE="$TEMP_DIR/$APPIMAGE_NAME"
    else
        # Older releases (pre-v2.5.0) do not ship an AppImage yet; fall back to
        # the raw tarball (manual updates only).
        echo "  ⚠  Latest release has no AppImage asset; falling back to the legacy tarball (manual updates only)."
        TARBALL_URL="$(echo "$RELEASE_JSON" | grep -o 'https://github.com/'"$REPO"'/releases/download/[^"]*\.tar\.gz' | head -n 1 || true)"
        if [ -z "$TARBALL_URL" ]; then
            echo "❌ Error: Could not determine latest release download URL."
            echo "   Please check https://github.com/$REPO/releases/latest"
            exit 1
        fi
        echo "  -> Downloading: $TARBALL_URL"
        TEMP_DIR=$(mktemp -d)
        fetch_url "$TARBALL_URL" "$TEMP_DIR/release.tar.gz"
        echo "  -> Extracting release package..."
        tar -xzf "$TEMP_DIR/release.tar.gz" -C "$TEMP_DIR"
        EXTRACTED_BIN=$(find "$TEMP_DIR" -type f \( -name "$EXEC_NAME" -o -name "${EXEC_NAME}-x86_64-linux" -o -name "${EXEC_NAME}-aarch64-linux" \) | head -n 1)
        if [ -n "$EXTRACTED_BIN" ]; then
            INSTALL_MODE="legacy-binary"
            BIN_SOURCE="$EXTRACTED_BIN"
        fi
    fi
fi

if [ "$INSTALL_MODE" = "appimage" ]; then
    if [ -z "$APPIMAGE_SOURCE" ] || [ ! -f "$APPIMAGE_SOURCE" ]; then
        echo "❌ Error: Could not locate or download Rhystic Tracker AppImage."
        exit 1
    fi

    echo "  -> Installing AppImage to $INSTALL_DIR/$APPIMAGE_NAME"
    cp -f "$APPIMAGE_SOURCE" "$INSTALL_DIR/$APPIMAGE_NAME"
    chmod +x "$INSTALL_DIR/$APPIMAGE_NAME"

    # CLI wrapper: keeps the familiar `rhystic-tracker` command while launching
    # the auto-updating AppImage with the correct environment.
    echo "  -> Installing launcher command $INSTALL_DIR/$EXEC_NAME"
    cat <<EOF > "$INSTALL_DIR/$EXEC_NAME"
#!/usr/bin/env bash
export GDK_BACKEND=x11
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export RHYSTIC_ENV=production
exec "$INSTALL_DIR/$APPIMAGE_NAME" "\$@"
EOF
    chmod +x "$INSTALL_DIR/$EXEC_NAME"
else
    if [ -z "$BIN_SOURCE" ]; then
        echo "❌ Error: Could not locate or download Rhystic Tracker binary."
        exit 1
    fi

    echo "  -> Installing legacy binary to $INSTALL_DIR/$EXEC_NAME (manual updates only)"
    cp -f "$BIN_SOURCE" "$INSTALL_DIR/$EXEC_NAME"
    chmod +x "$INSTALL_DIR/$EXEC_NAME"
fi

# Optional read-only memory helper for Live Library Sync. The AppImage bundles
# its own sidecar helper; this also installs it next to legacy tarball binaries
# or when building locally from the repository.
HELPER_SOURCE=""
if [ -n "$SCRIPT_DIR" ]; then
    if [ -f "$SCRIPT_DIR/src-tauri/target/release/rhystic-memread" ]; then
        HELPER_SOURCE="$SCRIPT_DIR/src-tauri/target/release/rhystic-memread"
    elif [ -n "$BIN_SOURCE" ] && [ -f "$(dirname "$BIN_SOURCE")/rhystic-memread" ]; then
        HELPER_SOURCE="$(dirname "$BIN_SOURCE")/rhystic-memread"
    fi
fi
if [ -z "$HELPER_SOURCE" ] && [ -n "$TEMP_DIR" ]; then
    HELPER_SOURCE="$(find "$TEMP_DIR" -type f -name "rhystic-memread" | head -n 1 || true)"
fi
if [ -n "$HELPER_SOURCE" ] && [ -f "$HELPER_SOURCE" ]; then
    echo "  -> Installing Live Library Sync helper to $INSTALL_DIR/rhystic-memread"
    cp -f "$HELPER_SOURCE" "$INSTALL_DIR/rhystic-memread"
    chmod +x "$INSTALL_DIR/rhystic-memread"
    echo "     Optional (only if direct memory read is denied): sudo setcap cap_sys_ptrace+ep $INSTALL_DIR/rhystic-memread"
elif [ "$INSTALL_MODE" = "appimage" ]; then
    echo "  -> Live Library Sync helper is bundled inside the AppImage."
fi

# Install helper scripts (e.g. avatar extractor) if present locally
SCRIPT_SOURCE=""
if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/src-tauri/scripts/extract_mtga_avatars.py" ]; then
    SCRIPT_SOURCE="$SCRIPT_DIR/src-tauri/scripts/extract_mtga_avatars.py"
elif [ -n "$TEMP_DIR" ] && [ -f "$TEMP_DIR/scripts/extract_mtga_avatars.py" ]; then
    SCRIPT_SOURCE="$TEMP_DIR/scripts/extract_mtga_avatars.py"
fi

if [ -n "$SCRIPT_SOURCE" ]; then
    mkdir -p "$HOME/.config/rhystic-tracker/scripts"
    cp -f "$SCRIPT_SOURCE" "$HOME/.config/rhystic-tracker/scripts/extract_mtga_avatars.py"
    chmod +x "$HOME/.config/rhystic-tracker/scripts/extract_mtga_avatars.py"
fi

# 3. Install App Icon
ICON_SOURCE=""
CANDIDATE_DIRS=()
if [ -n "$SCRIPT_DIR" ]; then
    CANDIDATE_DIRS+=("$SCRIPT_DIR")
fi
if [ -n "$TEMP_DIR" ]; then
    CANDIDATE_DIRS+=("$TEMP_DIR")
fi

for base in "${CANDIDATE_DIRS[@]}"; do
    for candidate in \
        "$base/src-tauri/icons/icon.png" \
        "$base/icons/icon.png" \
        "$base/icon.png"; do
        if [ -f "$candidate" ]; then
            ICON_SOURCE="$candidate"
            break 2
        fi
    done
    FOUND_ICON=$(find "$base" -type f -name "icon.png" 2>/dev/null | head -n 1 || true)
    if [ -n "$FOUND_ICON" ]; then
        ICON_SOURCE="$FOUND_ICON"
        break
    fi
done

if [ -n "$ICON_SOURCE" ]; then
    echo "  -> Installing application icon from: $ICON_SOURCE"
    cp -f "$ICON_SOURCE" "$ICON_DIR/$ICON_NAME.png"
else
    echo "  ⚠  No icon found — skipping icon installation."
    echo "     You can manually place a 512x512 PNG at: $ICON_DIR/$ICON_NAME.png"
fi

# 4. Generate & Install .desktop Launcher
DESKTOP_FILE="$DESKTOP_DIR/$EXEC_NAME.desktop"
echo "  -> Creating desktop launcher: $DESKTOP_FILE"

if [ "$INSTALL_MODE" = "appimage" ]; then
    EXEC_LINE="Exec=$INSTALL_DIR/$EXEC_NAME"
else
    EXEC_LINE="Exec=env GDK_BACKEND=x11 WEBKIT_DISABLE_COMPOSITING_MODE=1 RHYSTIC_ENV=production $INSTALL_DIR/$EXEC_NAME"
fi

cat <<EOF > "$DESKTOP_FILE"
[Desktop Entry]
Name=$APP_NAME
GenericName=MTG Arena Tracker
Comment=Real-time MTGA match tracking and deck analysis companion
$EXEC_LINE
Icon=$ICON_NAME
Terminal=false
Type=Application
Categories=Game;Utility;
StartupNotify=false
Keywords=mtg;magic;arena;tracker;rhystic;
EOF

chmod +x "$DESKTOP_FILE"

# 5. Update Desktop Databases if tools exist
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$DESKTOP_DIR" 2>/dev/null || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
fi

echo "✅ $APP_NAME successfully installed!"
if [ "$INSTALL_MODE" = "appimage" ]; then
    echo "   AppImage: $INSTALL_DIR/$APPIMAGE_NAME (auto-updates in-app)"
    echo "   Command:  $INSTALL_DIR/$EXEC_NAME"
else
    echo "   Binary:   $INSTALL_DIR/$EXEC_NAME (manual updates only; AppImage recommended)"
fi
echo "   Desktop:  $DESKTOP_FILE"
echo ""
echo "You can now launch '$APP_NAME' from your application menu (Rofi, Wofi, GNOME, KDE, etc.) or run 'rhystic-tracker'."
echo ""
echo "To uninstall, run:"
if [ "$INSTALL_MODE" = "appimage" ]; then
    echo "   rm $INSTALL_DIR/$APPIMAGE_NAME $INSTALL_DIR/$EXEC_NAME $DESKTOP_DIR/$EXEC_NAME.desktop $ICON_DIR/$ICON_NAME.png"
else
    echo "   rm $INSTALL_DIR/$EXEC_NAME $DESKTOP_DIR/$EXEC_NAME.desktop $ICON_DIR/$ICON_NAME.png"
fi
