"""
This script grabs all markdown files in an Obsidian vault that have "publish: true"
in their frontmatter and copies them to the Hugo content directory while rewriting
internal wikilinks in the copied output (without modifying the source vault).
"""

import hashlib
import os
import re
import shutil

import frontmatter

# Anchor paths relative to this script so it works from any working directory
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
VAULT_PATH = os.environ.get(
    "GARDEN_VAULT_PATH",
    os.path.abspath(os.path.join(REPO_ROOT, "..", "garden", "garden")),
)
HUGO_PATH = os.path.join(REPO_ROOT, "content")

PRINT_SKIPPED = False
SKIP_DIRECTORIES = {"Private", "Daily", "Templates"}
WIKILINK_RE = re.compile(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]")


def public_posts(base_path):
    public_files = []
    for root, dirs, files in os.walk(base_path):
        # Prune skipped directories in-place safely without mutating while iterating
        kept_dirs = []
        for d in dirs:
            if d in SKIP_DIRECTORIES:
                print(f"Skipping directory {d} because it's in the skip list.")
            else:
                kept_dirs.append(d)
        dirs[:] = kept_dirs

        for file in files:
            if file.endswith(".md"):
                file_path = os.path.join(root, file)
                post = frontmatter.load(file_path)
                if str(post.get("publish", "")).lower() == "true":
                    public_files.append(file_path)
    print(f"Found {len(public_files)} public files: {public_files}")
    return public_files


def target_hugo_url(file_path, category):
    """Computes the Hugo site-relative URL for a published note."""
    file_name = os.path.basename(file_path)
    file_dir = os.path.dirname(file_path)
    if file_name in ("index.md", "_index.md"):
        rel_dir = os.path.relpath(file_dir, VAULT_PATH)
        parts = [p for p in rel_dir.split(os.sep) if p and p != "."]
        if parts and parts[0] == category:
            return "/" + "/".join(parts) + "/"
        return "/" + "/".join([category] + parts) + "/"

    stem = os.path.splitext(file_name)[0].lower().replace(" ", "-")
    return f"/{category}/{stem}/"


def build_link_map(post_files):
    """Maps note titles and filenames to their target Hugo URLs for wikilink rewriting."""
    mapping = {}
    for file_path in post_files:
        post = frontmatter.load(file_path)
        category = post.get("category", "misc")
        url = target_hugo_url(file_path, category)
        title = post.get("title")
        if title:
            mapping[title] = url
        stem = os.path.splitext(os.path.basename(file_path))[0]
        if stem not in ("index", "_index"):
            mapping[stem] = url
    return mapping


def rewrite_wikilinks(content, links, file_path):
    """Rewrites [[target]] and [[target|alias]] wikilinks to Markdown links."""
    def replace_match(match):
        link = match.group(1).strip()
        alias = (match.group(2) or link).strip()
        target_url = links.get(link)
        if target_url:
            hugo_link = f"[{alias}]({target_url})"
            print(f"Replaced link '{match.group(0)}' with '{hugo_link}' in {file_path}.")
            return hugo_link
        print(f"Warning: Link '{link}' in {file_path} not found in link map. Leaving as is.")
        return match.group(0)

    return WIKILINK_RE.sub(replace_match, content)


def sync_note(file_path, links):
    post = frontmatter.load(file_path)
    category = post.get("category", "misc")
    if category == "misc" and post.get("catagory") is not None:
        print(f"Warning: 'catagory' is likely a typo in {file_path}. Using 'misc' as category.")

    file_dir = os.path.dirname(file_path)
    file_name = os.path.basename(file_path)
    dest_dir = os.path.join(HUGO_PATH, category)
    files = [file_path]

    # If the file is an index page bundle, copy sibling assets along with it
    if file_name in ("index.md", "_index.md"):
        rel_dir = os.path.relpath(file_dir, VAULT_PATH)
        rel_parts = [p for p in rel_dir.split(os.sep) if p and p != "."]
        if rel_parts and rel_parts[0] == category:
            dest_dir = os.path.join(HUGO_PATH, *rel_parts)
        else:
            dest_dir = os.path.join(HUGO_PATH, category, *rel_parts)
        for root, _, sub_files in os.walk(file_dir):
            for sub_file in sub_files:
                full_sub = os.path.join(root, sub_file)
                if full_sub != file_path:
                    files.append(full_sub)

    with open(file_path, "r", encoding="utf-8") as f:
        transformed_content = rewrite_wikilinks(f.read(), links, file_path)

    for src_file in files:
        dest_file = os.path.join(dest_dir, os.path.relpath(src_file, file_dir))
        os.makedirs(os.path.dirname(dest_file), exist_ok=True)

        if src_file == file_path:
            new_bytes = transformed_content.encode("utf-8")
            if os.path.exists(dest_file):
                with open(dest_file, "rb") as f:
                    if hashlib.md5(f.read()).digest() == hashlib.md5(new_bytes).digest():
                        if PRINT_SKIPPED:
                            print(f"File {dest_file} already exists and is up to date. Skipping.")
                        continue
                print(f"File {dest_file} has changed. Writing updated version.")
            else:
                print(f"New file {src_file}. Writing to {dest_file}.")
            with open(dest_file, "wb") as f:
                f.write(new_bytes)
        else:
            if os.path.exists(dest_file):
                with open(src_file, "rb") as f:
                    src_hash = hashlib.md5(f.read()).digest()
                with open(dest_file, "rb") as f:
                    dest_hash = hashlib.md5(f.read()).digest()
                if src_hash == dest_hash:
                    if PRINT_SKIPPED:
                        print(f"File {dest_file} already exists and is up to date. Skipping.")
                    continue
                print(f"File {dest_file} has changed. Copying new version.")
            else:
                print(f"New file {src_file}. Copying to {dest_file}.")
            shutil.copy2(src_file, dest_file)


if __name__ == "__main__":
    public_notes = public_posts(VAULT_PATH)
    links = build_link_map(public_notes)
    for note in public_notes:
        sync_note(note, links)