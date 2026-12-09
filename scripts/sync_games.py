import os
import json
import re
import requests
import pandas as pd

# --- CONFIGURATION ---
SHEET_CSV_URL = os.environ.get(
    "GAMES_SHEET_CSV_URL",
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vRIuRASQ_HlQiLMfa2SPx8jCt65vBzCq_ZMwTPAQLMg4v8W6luoIhimr5TDnLPNqhTieMRweKAS7fhJ/pub?gid=337005601&single=true&output=csv",
)

# Absolute Path Project Anchoring
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
DATA_OUTPUT_PATH = os.path.join(REPO_ROOT, "data", "games.json")
IMAGE_DIR_PATH = os.path.join(REPO_ROOT, "static", "images", "games")

# Read your GamesDB Token securely from your environment
GAMESDB_API_KEY = os.environ.get("GAMESDB_API_KEY")

# TheGamesDB maps platforms to exact ID integers.
PLATFORM_ID_MAP = {
    "nes": 7,
    "snes": 6,
    "n64": 3,
    "gcn": 2,
    "gamecube": 2,
    "wii": 9,
    "gb": 4,
    "gameboy": 4,
    "gbc": 41,
    "gba": 5,
    "ds": 8,
    "3ds": 4912,
    "switch": 4971,
    "switch2": 5021,
    "genesis": 18,
    "megadrive": 18,
    "segacd": 21,
    "sms": 35,
    "atari2600": 22,
    "ps1": 10,
    "ps2": 11,
    "psp": 13,
    "vita": 39,
    "pc": 1,
    "steamdeck": 1,
}


def slugify(text):
    """Converts game titles into clean, filesystem-safe strings."""
    text = str(text).lower().strip()
    text = re.sub(r"[^a-z0-9\s-]", "", text)
    return re.sub(r"[\s-]+", "-", text)


def clean_str(val):
    """Safely converts a pandas cell value to a stripped string, turning NaN/None into ''."""
    if val is None or pd.isna(val):
        return ""
    text = str(val).strip()
    return "" if text.lower() == "nan" else text


def parse_rating(val):
    """Safely parses a numeric rating, defaulting to 0 on empty or invalid cells."""
    if val is None or pd.isna(val):
        return 0
    try:
        return float(val)
    except (ValueError, TypeError):
        return 0


def resolve_platform_id(system):
    """Resolves a system string (including comma-separated values like 'pc, steam deck') to a GamesDB ID."""
    for part in system.split(","):
        key = re.sub(r"[^a-z0-9]", "", part.lower())
        if key in PLATFORM_ID_MAP:
            return PLATFORM_ID_MAP[key]
    return None


def get_best_match_game(games):
    """Given a list of game entries from TheGamesDB, determine the best match based on region priority."""
    if not games:
        return None

    # Priority order: North America > Europe > Japan > others
    for region_id in [1, 2, 4]:
        for game in games:
            if game.get("region_id") == region_id:
                return game

    return games[0]


def fetch_gamesdb_game(session, game_title, system):
    """
    Queries TheGamesDB API v1.1 search endpoint using fuzzy title match + platform filtering.
    Parses out the front boxart asset URL.
    """
    if not GAMESDB_API_KEY:
        return None

    platform_id = resolve_platform_id(system)

    search_url = "https://api.thegamesdb.net/v1.1/Games/ByGameName"
    params = {
        "apikey": GAMESDB_API_KEY,
        "name": game_title,
        "fields": "images",
        "include": "boxart",
    }
    if platform_id:
        params["filter[platform]"] = platform_id

    try:
        response = session.get(search_url, params=params, timeout=12)
        if response.status_code != 200:
            print(f"   ⚠️ TheGamesDB returned status {response.status_code} for '{game_title}'")
            return None

        data = response.json()
        boxart_meta = data.get("include", {}).get("boxart", {})
        base_urls = boxart_meta.get("base_url", {})
        base_img_url = base_urls.get("medium") or base_urls.get("thumb", "")
        games = data.get("data", {}).get("games", [])
        if not games:
            return None

        game = get_best_match_game(games)
        boxart_data = boxart_meta.get("data", {}).get(str(game.get("id")), [])
        for art in boxart_data:
            if art.get("type") == "boxart" and art.get("side") == "front":
                filename = art.get("filename")
                if filename:
                    game["boxart"] = f"{base_img_url}{filename}"
                    break

        return game

    except Exception as e:
        print(f"   ⚠️ TheGamesDB query exception for '{game_title}': {e}")
        return None


def find_existing_image(slug):
    """Returns the relative static image path if a local box art file exists, else ''."""
    for ext in (".png", ".jpg", ".jpeg", ".webp"):
        filename = f"{slug}{ext}"
        if os.path.exists(os.path.join(IMAGE_DIR_PATH, filename)):
            return f"images/games/{filename}"
    return ""


def main():
    if not GAMESDB_API_KEY:
        print("⚠️ GAMESDB_API_KEY not set — syncing spreadsheet data only (skipping new box art downloads).")

    print("🚀 Fetching latest game configurations from Google Sheets...")
    try:
        df = pd.read_csv(SHEET_CSV_URL)
    except Exception as e:
        print(f"❌ Error downloading spreadsheet: {e}")
        return

    os.makedirs(os.path.dirname(DATA_OUTPUT_PATH), exist_ok=True)
    os.makedirs(IMAGE_DIR_PATH, exist_ok=True)

    games_list = []
    session = requests.Session()

    for _, row in df.iterrows():
        title = clean_str(row.get("Title"))
        if not title:
            continue

        system = clean_str(row.get("System"))
        slug = slugify(title)
        image_rel_path = find_existing_image(slug)

        # Download missing box art when API key is configured
        if not image_rel_path and GAMESDB_API_KEY:
            print(f"🔍 Searching TheGamesDB for: {title} ({system})...")
            game_data = fetch_gamesdb_game(session, title, system)
            img_url = game_data.get("boxart") if game_data else None

            if img_url:
                try:
                    response = session.get(img_url, timeout=10)
                    if response.status_code == 200:
                        content_type = response.headers.get("Content-Type", "").lower()
                        ext = ".png" if "png" in content_type else ".jpg"
                        image_filename = f"{slug}{ext}"
                        local_image_path = os.path.join(IMAGE_DIR_PATH, image_filename)

                        with open(local_image_path, "wb") as handler:
                            handler.write(response.content)
                        image_rel_path = f"images/games/{image_filename}"
                        print(f"   ✅ Box Art downloaded: static/{image_rel_path}")
                    else:
                        print(f"   ⚠️ Asset download failed (Status {response.status_code})")
                except Exception as e:
                    print(f"   ⚠️ Image sync failed: {e}")
            else:
                print(f"   ⚠️ No front cover located for '{title}'")

        game_entry = {
            "title": title,
            "system": system,
            "completionType": clean_str(row.get("Completion Type")),
            "date": clean_str(row.get("Date")),
            "timeToBeat": clean_str(row.get("Time to Beat")),
            "cheats": clean_str(row.get("Cheats")).lower() in ("yes", "true"),
            "rating": parse_rating(row.get("Rating")),
            "notes": clean_str(row.get("Notes")),
            "image": image_rel_path,
        }
        games_list.append(game_entry)

    with open(DATA_OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(games_list, f, indent=4, ensure_ascii=False)

    print(f"\n🎉 Sync Complete! {len(games_list)} games written to data/games.json.")


if __name__ == "__main__":
    main()