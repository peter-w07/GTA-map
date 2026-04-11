#!/usr/bin/env python3
"""
Discord Image Scraper
=====================
Connects to your already-logged-in Chrome browser and scrapes images from a
Discord channel. For each message that has an attachment/image, the image is
saved using the message text as the filename. Messages without attachments are
skipped.

SETUP (pick ONE method):

  Method A — Remote Debugging (recommended, keeps you logged in):
    1. Close ALL Chrome windows first.
    2. Launch Chrome with debugging enabled:
         Linux:   google-chrome --remote-debugging-port=9222 --no-first-run
         Mac:     /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --remote-debugging-port=9222
         Windows: chrome.exe --remote-debugging-port=9222
    3. Log into Discord in that Chrome window if needed.
    4. Run this script:  python discord_scraper.py

  Method B — Chrome Profile (uses your existing login cookies, no extra flags):
    1. Make sure Chrome is CLOSED before running the script.
    2. Run:  python discord_scraper.py --profile

REQUIREMENTS:
    pip install selenium requests

The ChromeDriver must match your installed Chrome version.
Download from: https://chromedriver.chromium.org/downloads
Or install via: pip install chromedriver-autoinstaller
"""

import os
import re
import sys
import time
import random
import argparse
import requests
import urllib.parse
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.common.exceptions import (
    TimeoutException,
    NoSuchElementException,
    StaleElementReferenceException,
)

# ── Configuration ─────────────────────────────────────────────────────────────

DISCORD_URL = "https://discord.com/channels/323362167736893440/1119265475617095844"
OUTPUT_DIR  = "discord_images"

# How many times to scroll without finding new messages before stopping
NO_NEW_MESSAGES_LIMIT = 8

# Pixels to scroll up each step (randomised ±30 %)
BASE_SCROLL_PX = 500

# ─────────────────────────────────────────────────────────────────────────────


def human_sleep(min_s: float = 0.8, max_s: float = 2.5) -> None:
    """Random sleep to mimic human pacing."""
    time.sleep(random.uniform(min_s, max_s))


def sanitize_filename(text: str, max_length: int = 120) -> str:
    """Turn message text into a safe, readable filename."""
    # Replace characters that are invalid on most file systems
    sanitized = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", text)
    # Collapse runs of whitespace / underscores
    sanitized = re.sub(r"[\s_]+", "_", sanitized).strip("_. ")
    return (sanitized[:max_length] if len(sanitized) > max_length else sanitized) or "unnamed"


def get_extension(url: str) -> str:
    """Derive a file extension from the URL path."""
    path = urllib.parse.urlparse(url).path
    _, ext = os.path.splitext(path)
    return ext.lower() if ext.lower() in {".png", ".jpg", ".jpeg", ".gif", ".webp"} else ".png"


def unique_path(directory: str, base: str, ext: str) -> str:
    """Return a filepath that does not already exist."""
    candidate = os.path.join(directory, f"{base}{ext}")
    counter = 1
    while os.path.exists(candidate):
        candidate = os.path.join(directory, f"{base}_{counter}{ext}")
        counter += 1
    return candidate


def download_image(url: str, filepath: str) -> bool:
    """Download a single image; return True on success."""
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
        )
    }
    try:
        r = requests.get(url, headers=headers, timeout=30, stream=True)
        r.raise_for_status()
        with open(filepath, "wb") as fh:
            for chunk in r.iter_content(8192):
                fh.write(chunk)
        return True
    except Exception as exc:
        print(f"    [!] Download failed: {exc}")
        return False


# ── Chrome connection helpers ─────────────────────────────────────────────────

def connect_remote_debugging() -> webdriver.Chrome:
    """Attach to a Chrome instance already running with --remote-debugging-port=9222."""
    opts = Options()
    opts.add_experimental_option("debuggerAddress", "localhost:9222")
    driver = webdriver.Chrome(options=opts)
    print("[+] Attached to existing Chrome via remote debugging.")
    return driver


def connect_with_profile() -> webdriver.Chrome:
    """Launch Chrome using the user's default profile (already logged in)."""
    opts = Options()

    # Locate the profile directory for the current platform
    home = Path.home()
    candidates = [
        home / ".config" / "google-chrome",                            # Linux
        home / "Library" / "Application Support" / "Google" / "Chrome",  # macOS
        home / "AppData" / "Local" / "Google" / "Chrome" / "User Data",  # Windows
    ]
    profile_dir = next((str(p) for p in candidates if p.exists()), None)

    if profile_dir:
        opts.add_argument(f"--user-data-dir={profile_dir}")
        opts.add_argument("--profile-directory=Default")
        print(f"[+] Using Chrome profile: {profile_dir}")
    else:
        print("[!] Could not find Chrome profile directory; launching fresh instance.")

    opts.add_argument("--no-first-run")
    opts.add_argument("--no-default-browser-check")
    opts.add_argument("--disable-blink-features=AutomationControlled")
    opts.add_experimental_option("excludeSwitches", ["enable-automation"])

    driver = webdriver.Chrome(options=opts)
    print("[+] Chrome launched with user profile.")
    return driver


# ── Discord-specific helpers ──────────────────────────────────────────────────

# Selectors are intentionally broad (class *contains*) because Discord obfuscates names.
MSG_LIST_ITEM_CSS   = 'li[id^="chat-messages-"]'
MSG_CONTENT_CSS     = '[id^="message-content-"], [class*="messageContent"]'
ATTACHMENT_CSS      = (
    '[class*="imageWrapper"], [class*="attachWrapper"], '
    '[class*="mediaAttachment"], [class*="attachment-"]'
)
SCROLLER_CSS        = '[class*="scroller"]'


def find_scroller(driver: webdriver.Chrome):
    """Return the Discord message scroller element."""
    try:
        return driver.find_element(By.CSS_SELECTOR, SCROLLER_CSS)
    except NoSuchElementException:
        return None


def extract_image_url(attachment_el) -> str | None:
    """Pull the best image URL out of an attachment element."""
    # 1. Anchor with direct image href
    try:
        for a in attachment_el.find_elements(By.TAG_NAME, "a"):
            href = a.get_attribute("href") or ""
            if any(href.lower().endswith(ext) for ext in (".png", ".jpg", ".jpeg", ".gif", ".webp")):
                return href
    except StaleElementReferenceException:
        return None

    # 2. <img> src
    try:
        img = attachment_el.find_element(By.TAG_NAME, "img")
        src = img.get_attribute("src") or ""
        if src.startswith("http"):
            return src
    except (NoSuchElementException, StaleElementReferenceException):
        pass

    return None


def get_message_text(item_el) -> str:
    """Extract the visible text from a message list item."""
    try:
        content = item_el.find_element(By.CSS_SELECTOR, MSG_CONTENT_CSS)
        text = content.text.strip()
        if text:
            return text
    except (NoSuchElementException, StaleElementReferenceException):
        pass

    # Fallback: any text visible in the item
    try:
        text = item_el.text.strip().splitlines()[0]
        if text:
            return text
    except Exception:
        pass

    return ""


# ── Main scraping loop ────────────────────────────────────────────────────────

def scrape(driver: webdriver.Chrome, output_dir: str) -> None:
    Path(output_dir).mkdir(parents=True, exist_ok=True)

    processed_ids: set[str] = set()
    scroll_attempts       = 0
    no_new_streak         = 0

    print(f"[*] Saving images to → {os.path.abspath(output_dir)}/\n")

    while True:
        # ── Collect visible messages ──────────────────────────────────────
        try:
            items = driver.find_elements(By.CSS_SELECTOR, MSG_LIST_ITEM_CSS)
        except Exception as exc:
            print(f"[!] Could not find message elements: {exc}")
            human_sleep(2, 4)
            continue

        new_this_round = 0

        for item in items:
            try:
                msg_id = item.get_attribute("id")
                if not msg_id or msg_id in processed_ids:
                    continue

                # Check for image/attachment children
                attachments = item.find_elements(By.CSS_SELECTOR, ATTACHMENT_CSS)
                if not attachments:
                    processed_ids.add(msg_id)
                    continue

                msg_text = get_message_text(item)
                base_name = sanitize_filename(msg_text) if msg_text else msg_id.replace("chat-messages-", "msg_")

                saved_count = 0
                for idx, att in enumerate(attachments):
                    url = extract_image_url(att)
                    if not url:
                        continue

                    ext = get_extension(url)
                    suffix = f"_{idx + 1}" if len(attachments) > 1 else ""
                    filepath = unique_path(output_dir, f"{base_name}{suffix}", ext)

                    print(f"  ↓ {os.path.basename(filepath)}")
                    if download_image(url, filepath):
                        saved_count += 1
                    human_sleep(0.2, 0.7)

                processed_ids.add(msg_id)
                if saved_count:
                    new_this_round += 1

            except StaleElementReferenceException:
                continue  # Element disappeared during scroll; harmless
            except Exception as exc:
                print(f"  [!] Error on message: {exc}")
                continue

        # ── Scroll up to reveal older messages ────────────────────────────
        scroller = find_scroller(driver)
        if scroller is None:
            print("[!] Scroller not found – trying window scroll.")
            driver.execute_script("window.scrollBy(0, -500)")
        else:
            px = int(BASE_SCROLL_PX * random.uniform(0.7, 1.3))
            driver.execute_script(f"arguments[0].scrollBy(0, -{px})", scroller)

        scroll_attempts += 1
        total = len(processed_ids)

        if new_this_round == 0:
            no_new_streak += 1
            print(f"  [scroll {scroll_attempts}] No new messages ({no_new_streak}/{NO_NEW_MESSAGES_LIMIT}) — total processed: {total}")
        else:
            no_new_streak = 0
            print(f"  [scroll {scroll_attempts}] +{new_this_round} images — total processed: {total}")

        if no_new_streak >= NO_NEW_MESSAGES_LIMIT:
            print("\n[+] Reached top of channel (no new messages). Done.")
            break

        # Human-paced delay between scrolls
        human_sleep(1.2, 3.0)


# ── Entry point ───────────────────────────────────────────────────────────────

def parse_args():
    p = argparse.ArgumentParser(description="Discord image scraper using logged-in Chrome.")
    p.add_argument(
        "--profile", action="store_true",
        help="Launch Chrome using your existing user profile instead of attaching to a running instance."
    )
    p.add_argument(
        "--output", default=OUTPUT_DIR,
        help=f"Directory to save images (default: {OUTPUT_DIR})"
    )
    return p.parse_args()


def main():
    args = parse_args()
    driver = None

    try:
        # ── Connect to Chrome ─────────────────────────────────────────────
        if args.profile:
            driver = connect_with_profile()
        else:
            try:
                driver = connect_remote_debugging()
            except Exception as exc:
                print(f"[!] Remote debugging failed ({exc}). Falling back to profile mode.")
                driver = connect_with_profile()

        # ── Navigate to Discord channel ───────────────────────────────────
        if driver.current_url.startswith(DISCORD_URL):
            print("[+] Already on target channel.")
        else:
            print(f"[*] Navigating to Discord channel …")
            driver.get(DISCORD_URL)
            human_sleep(4, 6)

        # ── Wait for messages to appear ───────────────────────────────────
        print("[*] Waiting for messages to load …")
        try:
            WebDriverWait(driver, 45).until(
                EC.presence_of_element_located((By.CSS_SELECTOR, MSG_LIST_ITEM_CSS))
            )
        except TimeoutException:
            print("[!] Timed out waiting for messages. Are you logged in?")
            sys.exit(1)

        human_sleep(2, 3)

        # ── Jump to the very bottom so we scroll upward from newest ───────
        print("[*] Jumping to bottom of channel …")
        scroller = find_scroller(driver)
        if scroller:
            driver.execute_script("arguments[0].scrollTop = arguments[0].scrollHeight", scroller)
        else:
            driver.execute_script("window.scrollTo(0, document.body.scrollHeight)")
        human_sleep(2, 4)

        # ── Scrape ────────────────────────────────────────────────────────
        scrape(driver, args.output)

    except KeyboardInterrupt:
        print("\n[!] Interrupted by user.")
    except Exception as exc:
        print(f"\n[!] Fatal error: {exc}")
        import traceback; traceback.print_exc()
    finally:
        if driver:
            print("[*] Leaving browser open (you were using it).")


if __name__ == "__main__":
    main()
