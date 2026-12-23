use crate::artwork::{decode_data_url, validate_artwork_bytes};
use crate::models::{
    ApplyResult, ApplyTagsRequest, ExtraTag, TagSnapshot, TagValues, TrackFileInfo,
};
use lofty::config::{ParseOptions, WriteOptions};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::flac::FlacFile;
use lofty::id3::v1::Id3v1Tag;
use lofty::id3::v2::Frame;
use lofty::mpeg::MpegFile;
use lofty::ogg::tag::VorbisComments;
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::tag::items::Timestamp;
use lofty::tag::{Accessor, ItemKey, Tag, TagExt, TagType};
use std::fs;
use std::path::{Path, PathBuf};

pub fn is_supported_audio_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| matches!(ext.to_ascii_lowercase().as_str(), "mp3" | "flac"))
        .unwrap_or(false)
}

pub fn read_track_info(path: &Path) -> Result<TrackFileInfo, String> {
    if !path.is_file() {
        return Err(format!("File non trovato: {}", path.display()));
    }
    if !is_supported_audio_path(path) {
        return Err(format!(
            "Formato non supportato per {}: supportati MP3 e FLAC.",
            path.display()
        ));
    }

    let metadata = fs::metadata(path).map_err(|err| {
        format!(
            "Impossibile leggere i dati del file {}: {err}",
            path.display()
        )
    })?;

    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .to_string();
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();

    let mut tags = match lofty::read_from_path(path) {
        Ok(tagged_file) => tagged_file
            .primary_tag()
            .or_else(|| tagged_file.first_tag())
            .map(snapshot_from_tag)
            .unwrap_or_default(),
        Err(err) => {
            return Ok(TrackFileInfo {
                path: path.to_string_lossy().into_owned(),
                file_name,
                extension,
                size_bytes: metadata.len(),
                tags: TagSnapshot::default(),
                error: Some(format!("Impossibile leggere i tag: {err}")),
            });
        }
    };
    tags.extra_tags = read_extra_tags(path);

    Ok(TrackFileInfo {
        path: path.to_string_lossy().into_owned(),
        file_name,
        extension,
        size_bytes: metadata.len(),
        tags,
        error: None,
    })
}

fn snapshot_from_tag(tag: &Tag) -> TagSnapshot {
    let year = tag
        .date()
        .map(|date| date.year.to_string())
        .or_else(|| tag.get_string(ItemKey::Year).map(str::to_string));

    let lyrics = tag
        .get_string(ItemKey::Lyrics)
        .or_else(|| tag.get_string(ItemKey::UnsyncLyrics))
        .map(str::to_string);

    let first_picture = tag.pictures().first();
    let artwork_mime = first_picture.and_then(|picture| {
        picture
            .mime_type()
            .map(|mime| match mime {
                MimeType::Png => "image/png",
                MimeType::Jpeg => "image/jpeg",
                MimeType::Gif => "image/gif",
                MimeType::Bmp => "image/bmp",
                MimeType::Tiff => "image/tiff",
                _ => "application/octet-stream",
            })
            .map(str::to_string)
    });

    TagSnapshot {
        title: tag.title().map(|value| value.into_owned()),
        artist: tag.artist().map(|value| value.into_owned()),
        album: tag.album().map(|value| value.into_owned()),
        album_artist: tag.get_string(ItemKey::AlbumArtist).map(str::to_string),
        track_number: tag.track(),
        track_total: tag.track_total(),
        disc_number: tag.disk(),
        disc_total: tag.disk_total(),
        year,
        genre: tag.genre().map(|value| value.into_owned()),
        composer: tag.get_string(ItemKey::Composer).map(str::to_string),
        comment: tag.comment().map(|value| value.into_owned()),
        lyrics,
        isrc: tag.get_string(ItemKey::Isrc).map(str::to_string),
        has_artwork: first_picture.is_some(),
        artwork_mime,
        artwork_bytes: first_picture.and_then(|picture| u32::try_from(picture.data().len()).ok()),
        extra_tags: Vec::new(),
    }
}

fn trimmed_non_empty(value: &str) -> Option<&str> {
    let trimmed = value.trim();
    (!trimmed.is_empty()).then_some(trimmed)
}

/// Keys already shown in `TagSnapshot`; they must not be repeated as extra tags.
fn is_displayed_item_key(key: ItemKey) -> bool {
    matches!(
        key,
        ItemKey::TrackTitle
            | ItemKey::TrackArtist
            | ItemKey::AlbumTitle
            | ItemKey::AlbumArtist
            | ItemKey::TrackNumber
            | ItemKey::TrackTotal
            | ItemKey::DiscNumber
            | ItemKey::DiscTotal
            | ItemKey::RecordingDate
            | ItemKey::Year
            | ItemKey::Genre
            | ItemKey::Composer
            | ItemKey::Comment
            | ItemKey::Lyrics
            | ItemKey::UnsyncLyrics
            | ItemKey::Isrc
    )
}

fn is_displayed_id3v2_frame(frame_id: &str) -> bool {
    ItemKey::from_key(TagType::Id3v2, frame_id).is_some_and(is_displayed_item_key)
}

fn is_vorbis_artwork_key(key: &str) -> bool {
    matches!(
        key.to_ascii_uppercase().as_str(),
        "METADATA_BLOCK_PICTURE" | "COVERART" | "COVERARTMIME"
    )
}

fn vorbis_extra_tags(comments: &VorbisComments) -> Vec<ExtraTag> {
    let mut extras = Vec::new();
    for (key, value) in comments.items() {
        let Some(value) = trimmed_non_empty(value) else {
            continue;
        };
        if is_vorbis_artwork_key(key) {
            continue;
        }
        if ItemKey::from_key(TagType::VorbisComments, key).is_some_and(is_displayed_item_key) {
            continue;
        }
        extras.push(ExtraTag {
            key: key.to_string(),
            value: value.to_string(),
        });
    }
    extras
}

fn user_text_key(description: &str, fallback: &str) -> Option<String> {
    let description = description.trim();
    if description.is_empty() {
        return Some(fallback.to_string());
    }
    if ItemKey::from_key(TagType::Id3v2, description).is_some_and(is_displayed_item_key) {
        return None;
    }
    Some(description.to_string())
}

fn id3v2_frame_extra_tag(frame: &Frame<'_>) -> Option<ExtraTag> {
    let frame_id = frame.id_str();
    match frame {
        Frame::Text(text) => {
            if is_displayed_id3v2_frame(frame_id) {
                return None;
            }
            trimmed_non_empty(&text.value).map(|value| ExtraTag {
                key: frame_id.to_string(),
                value: value.to_string(),
            })
        }
        Frame::UserText(text) => {
            let key = user_text_key(&text.description, "TXXX")?;
            trimmed_non_empty(&text.content).map(|value| ExtraTag {
                key,
                value: value.to_string(),
            })
        }
        Frame::Url(url) => {
            if is_displayed_id3v2_frame(frame_id) {
                return None;
            }
            trimmed_non_empty(url.url()).map(|value| ExtraTag {
                key: frame_id.to_string(),
                value: value.to_string(),
            })
        }
        Frame::UserUrl(url) => {
            let key = user_text_key(&url.description, "WXXX")?;
            trimmed_non_empty(&url.content).map(|value| ExtraTag {
                key,
                value: value.to_string(),
            })
        }
        Frame::Timestamp(timestamp) => {
            if is_displayed_id3v2_frame(frame_id) {
                return None;
            }
            Some(ExtraTag {
                key: frame_id.to_string(),
                value: timestamp.timestamp.to_string(),
            })
        }
        Frame::Popularimeter(popm) => {
            let mut details = Vec::new();
            if let Some(email) = trimmed_non_empty(&popm.email) {
                details.push(format!("email={email}"));
            }
            details.push(format!("rating={}", popm.rating));
            details.push(format!("counter={}", popm.counter));
            Some(ExtraTag {
                key: frame_id.to_string(),
                value: details.join(", "),
            })
        }
        Frame::KeyValue(pairs) => {
            if is_displayed_id3v2_frame(frame_id) {
                return None;
            }
            let rendered: Vec<String> = pairs
                .key_value_pairs
                .iter()
                .filter_map(|(key, value)| {
                    let value = trimmed_non_empty(value)?;
                    Some(format!("{}={value}", key.trim()))
                })
                .collect();
            if rendered.is_empty() {
                None
            } else {
                Some(ExtraTag {
                    key: frame_id.to_string(),
                    value: rendered.join("; "),
                })
            }
        }
        Frame::Ownership(ownership) => {
            let mut details = Vec::new();
            if let Some(price) = trimmed_non_empty(&ownership.price_paid) {
                details.push(format!("price={price}"));
            }
            if let Some(date) = trimmed_non_empty(&ownership.date_of_purchase) {
                details.push(format!("date={date}"));
            }
            if let Some(seller) = trimmed_non_empty(&ownership.seller) {
                details.push(format!("seller={seller}"));
            }
            if details.is_empty() {
                None
            } else {
                Some(ExtraTag {
                    key: frame_id.to_string(),
                    value: details.join(", "),
                })
            }
        }
        // COMM/USLT and pictures feed the displayed fields; binary/unknown
        // frames are not useful as text.
        _ => None,
    }
}

fn read_mp3_extra_tags(path: &Path) -> Option<Vec<ExtraTag>> {
    let mut file = fs::File::open(path).ok()?;
    let parse_options = ParseOptions::new()
        .read_properties(false)
        .read_cover_art(false);
    let mpeg = MpegFile::read_from(&mut file, parse_options).ok()?;
    let id3v2 = mpeg.id3v2()?;
    Some(id3v2.iter().filter_map(id3v2_frame_extra_tag).collect())
}

fn read_flac_extra_tags(path: &Path) -> Option<Vec<ExtraTag>> {
    let mut file = fs::File::open(path).ok()?;
    let parse_options = ParseOptions::new()
        .read_properties(false)
        .read_cover_art(false);
    let flac = FlacFile::read_from(&mut file, parse_options).ok()?;
    let comments = flac.vorbis_comments()?;
    Some(vorbis_extra_tags(comments))
}

fn read_extra_tags(path: &Path) -> Vec<ExtraTag> {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp3") => read_mp3_extra_tags(path).unwrap_or_default(),
        Some("flac") => read_flac_extra_tags(path).unwrap_or_default(),
        _ => Vec::new(),
    }
}

fn backup_path_for(path: &Path) -> PathBuf {
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("track");
    path.with_file_name(format!("{file_name}.bak"))
}

fn is_mp3_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("mp3"))
        .unwrap_or(false)
}

/// Validate a requested new file name and resolve it inside the source folder.
/// Refuses path separators, invalid characters, extension changes and existing
/// destination files so that nothing is modified when validation fails.
fn resolve_rename_target(
    source: &Path,
    requested: Option<&str>,
) -> Result<Option<PathBuf>, String> {
    let Some(raw) = requested else {
        return Ok(None);
    };
    if raw.is_empty() || raw.trim() != raw {
        return Err("Nome file di destinazione non valido: non può essere vuoto o iniziare/finire con spazi.".to_string());
    }
    if raw == "." || raw == ".." || raw.contains('/') || raw.contains('\\') || raw.contains('\0') {
        return Err(format!(
            "Nome file di destinazione non valido: \"{raw}\" non può contenere separatori di cartella."
        ));
    }
    if raw.chars().any(|c| c.is_control()) {
        return Err(format!(
            "Nome file di destinazione non valido: \"{raw}\" contiene caratteri di controllo."
        ));
    }

    let target = source.with_file_name(raw);
    if target.file_name().and_then(|name| name.to_str()) != Some(raw) {
        return Err(format!("Nome file di destinazione non valido: \"{raw}\"."));
    }

    let source_ext = source
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let target_ext = target
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !is_supported_audio_path(&target) || target_ext != source_ext {
        return Err(format!(
            "Il nuovo nome file \"{raw}\" deve mantenere l'estensione .{source_ext} del file originale."
        ));
    }

    if target == source {
        return Ok(None);
    }

    if target.exists() {
        // On case-insensitive filesystems (macOS) a case-only rename may report
        // the destination as existing even though it is the same file.
        let same_file = match (fs::canonicalize(source), fs::canonicalize(&target)) {
            (Ok(left), Ok(right)) => left == right,
            _ => false,
        };
        if !same_file {
            return Err(format!(
                "Esiste già un file chiamato \"{raw}\" nella cartella di destinazione."
            ));
        }
    }

    Ok(Some(target))
}

fn field_selected(fields: &[String], name: &str) -> bool {
    fields.iter().any(|field| field == name)
}

fn non_empty(value: &Option<String>) -> Option<&str> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn parse_number(field: &str, value: &str) -> Result<u32, String> {
    value.trim().parse::<u32>().map_err(|_| {
        format!(
            "Valore non valido per il campo {field}: \"{}\"",
            value.trim()
        )
    })
}

fn parse_year(value: &str) -> Result<u16, String> {
    let trimmed = value.trim();
    let digits: String = trimmed
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .take(4)
        .collect();
    if digits.len() != 4 {
        return Err(format!(
            "Valore non valido per il campo year: \"{trimmed}\" (atteso un anno a 4 cifre)"
        ));
    }
    digits
        .parse::<u16>()
        .map_err(|_| format!("Valore non valido per il campo year: \"{trimmed}\""))
}

fn remove_selected_keys(tag: &mut Tag, fields: &[String]) {
    if field_selected(fields, "title") {
        tag.remove_title();
    }
    if field_selected(fields, "artist") {
        tag.remove_artist();
    }
    if field_selected(fields, "album") {
        tag.remove_album();
    }
    if field_selected(fields, "albumArtist") {
        tag.remove_key(ItemKey::AlbumArtist);
    }
    if field_selected(fields, "trackNumber") {
        tag.remove_track();
    }
    if field_selected(fields, "trackTotal") {
        tag.remove_track_total();
    }
    if field_selected(fields, "discNumber") {
        tag.remove_disk();
    }
    if field_selected(fields, "discTotal") {
        tag.remove_disk_total();
    }
    if field_selected(fields, "year") {
        tag.remove_date();
        tag.remove_key(ItemKey::Year);
        tag.remove_key(ItemKey::ReleaseDate);
    }
    if field_selected(fields, "genre") {
        tag.remove_genre();
    }
    if field_selected(fields, "composer") {
        tag.remove_key(ItemKey::Composer);
    }
    if field_selected(fields, "comment") {
        tag.remove_comment();
    }
    if field_selected(fields, "lyrics") {
        tag.remove_key(ItemKey::Lyrics);
        tag.remove_key(ItemKey::UnsyncLyrics);
    }
    if field_selected(fields, "isrc") {
        tag.remove_key(ItemKey::Isrc);
    }
    if field_selected(fields, "artwork") {
        while tag.picture_count() > 0 {
            tag.remove_picture(0);
        }
    }
}

pub fn apply_tags(request: &ApplyTagsRequest) -> Result<ApplyResult, String> {
    let path = Path::new(&request.path);
    if !path.is_file() {
        return Err(format!("File non trovato: {}", path.display()));
    }
    if !is_supported_audio_path(path) {
        return Err(format!(
            "Formato non supportato per {}: supportati MP3 e FLAC.",
            path.display()
        ));
    }

    // Validate artwork upfront, before touching the audio file.
    let artwork = if field_selected(&request.fields, "artwork") {
        let data_url = request.artwork_data_url.as_deref().ok_or_else(|| {
            "Copertina selezionata ma nessuna immagine disponibile. Scaricala o deseleziona il tag copertina."
                .to_string()
        })?;
        let (_, bytes) = decode_data_url(data_url)?;
        let mime = validate_artwork_bytes(&bytes)?;
        Some((mime, bytes))
    } else {
        None
    };

    // Validate numeric fields upfront as well.
    let track_number = if field_selected(&request.fields, "trackNumber") {
        non_empty(&request.values.track_number)
            .map(|value| parse_number("trackNumber", value))
            .transpose()?
    } else {
        None
    };
    let track_total = if field_selected(&request.fields, "trackTotal") {
        non_empty(&request.values.track_total)
            .map(|value| parse_number("trackTotal", value))
            .transpose()?
    } else {
        None
    };
    let disc_number = if field_selected(&request.fields, "discNumber") {
        non_empty(&request.values.disc_number)
            .map(|value| parse_number("discNumber", value))
            .transpose()?
    } else {
        None
    };
    let disc_total = if field_selected(&request.fields, "discTotal") {
        non_empty(&request.values.disc_total)
            .map(|value| parse_number("discTotal", value))
            .transpose()?
    } else {
        None
    };

    // Validate the rename destination before touching the file or creating a backup.
    let rename_target = resolve_rename_target(path, request.rename_file_name.as_deref())?;

    let backup_path = if request.backup {
        let backup = backup_path_for(path);
        fs::copy(path, &backup)
            .map_err(|err| format!("Impossibile creare il backup {}: {err}", backup.display()))?;
        Some(backup.to_string_lossy().into_owned())
    } else {
        None
    };

    let mut tagged_file = lofty::read_from_path(path)
        .map_err(|err| format!("Impossibile leggere i tag di {}: {err}", path.display()))?;
    let tag_type = tagged_file.primary_tag_type();
    if tagged_file.primary_tag_mut().is_none() {
        tagged_file.insert_tag(Tag::new(tag_type));
    }
    let tag = tagged_file
        .primary_tag_mut()
        .ok_or_else(|| "Impossibile creare il tag principale nel file.".to_string())?;

    if request.remove_unselected_tags {
        tag.clear();
        // Drop format-specific companion data (unknown ID3v2 frames, TXXX/WXXX
        // and Vorbis comments) as well; `clear` alone leaves it in place.
        tag.re_map(tag_type);
        while tag.picture_count() > 0 {
            tag.remove_picture(0);
        }
    } else {
        remove_selected_keys(tag, &request.fields);
    }

    // Sidecar-only lyrics: never keep an embedded copy in the audio file.
    if request.sidecar_lyrics && !field_selected(&request.fields, "lyrics") {
        tag.remove_key(ItemKey::Lyrics);
        tag.remove_key(ItemKey::UnsyncLyrics);
    }

    let mut written_fields: Vec<String> = Vec::new();
    let values: &TagValues = &request.values;

    if field_selected(&request.fields, "title") {
        if let Some(value) = non_empty(&values.title) {
            tag.set_title(value.to_string());
            written_fields.push("title".to_string());
        }
    }
    if field_selected(&request.fields, "artist") {
        if let Some(value) = non_empty(&values.artist) {
            tag.set_artist(value.to_string());
            written_fields.push("artist".to_string());
        }
    }
    if field_selected(&request.fields, "album") {
        if let Some(value) = non_empty(&values.album) {
            tag.set_album(value.to_string());
            written_fields.push("album".to_string());
        }
    }
    if field_selected(&request.fields, "albumArtist") {
        if let Some(value) = non_empty(&values.album_artist) {
            if tag.insert_text(ItemKey::AlbumArtist, value.to_string()) {
                written_fields.push("albumArtist".to_string());
            } else {
                return Err("Il formato non supporta il tag Album Artist.".to_string());
            }
        }
    }
    if let Some(value) = track_number {
        tag.set_track(value);
        written_fields.push("trackNumber".to_string());
    }
    if let Some(value) = track_total {
        tag.set_track_total(value);
        written_fields.push("trackTotal".to_string());
    }
    if let Some(value) = disc_number {
        tag.set_disk(value);
        written_fields.push("discNumber".to_string());
    }
    if let Some(value) = disc_total {
        tag.set_disk_total(value);
        written_fields.push("discTotal".to_string());
    }
    if field_selected(&request.fields, "year") {
        if let Some(value) = non_empty(&values.year) {
            let year = parse_year(value)?;
            tag.set_date(Timestamp {
                year,
                month: None,
                day: None,
                hour: None,
                minute: None,
                second: None,
            });
            written_fields.push("year".to_string());
        }
    }
    if field_selected(&request.fields, "genre") {
        if let Some(value) = non_empty(&values.genre) {
            tag.set_genre(value.to_string());
            written_fields.push("genre".to_string());
        }
    }
    if field_selected(&request.fields, "composer") {
        if let Some(value) = non_empty(&values.composer) {
            if tag.insert_text(ItemKey::Composer, value.to_string()) {
                written_fields.push("composer".to_string());
            } else {
                return Err("Il formato non supporta il tag Compositore.".to_string());
            }
        }
    }
    if field_selected(&request.fields, "comment") {
        if let Some(value) = non_empty(&values.comment) {
            tag.set_comment(value.to_string());
            written_fields.push("comment".to_string());
        }
    }
    if field_selected(&request.fields, "lyrics") {
        if let Some(value) = non_empty(&values.lyrics) {
            let key = match tag.tag_type() {
                TagType::Id3v2 => ItemKey::UnsyncLyrics,
                _ => ItemKey::Lyrics,
            };
            if tag.insert_text(key, value.to_string()) {
                written_fields.push("lyrics".to_string());
            } else {
                return Err("Il formato non supporta il tag Testo.".to_string());
            }
        }
    }
    if field_selected(&request.fields, "isrc") {
        if let Some(value) = non_empty(&values.isrc) {
            if tag.insert_text(ItemKey::Isrc, value.to_string()) {
                written_fields.push("isrc".to_string());
            } else {
                return Err("Il formato non supporta il tag ISRC.".to_string());
            }
        }
    }
    if field_selected(&request.fields, "artwork") {
        if let Some((mime, bytes)) = artwork {
            let mime_type = match mime.as_str() {
                "image/png" => MimeType::Png,
                _ => MimeType::Jpeg,
            };
            let picture = Picture::unchecked(bytes)
                .pic_type(PictureType::CoverFront)
                .mime_type(mime_type)
                .build();
            while tag.picture_count() > 0 {
                tag.remove_picture(0);
            }
            tag.push_picture(picture);
            written_fields.push("artwork".to_string());
        }
    }

    let final_tag = tag.clone();
    tag.save_to_path(path, WriteOptions::default())
        .map_err(|err| format!("Impossibile scrivere i tag in {}: {err}", path.display()))?;
    drop(tagged_file);

    let mut id3v1_written = false;
    if request.write_id3v1 && is_mp3_path(path) {
        let id3v1: Id3v1Tag = final_tag.into();
        id3v1
            .save_to_path(path, WriteOptions::default())
            .map_err(|err| {
                format!(
                    "Impossibile scrivere il tag ID3v1 in {}: {err}",
                    path.display()
                )
            })?;
        id3v1_written = true;
    }

    let original_path = path.to_path_buf();
    let mut previous_path = None;
    let mut final_path = original_path.clone();
    if let Some(target) = rename_target {
        fs::rename(&original_path, &target).map_err(|err| {
            format!(
                "Impossibile rinominare {} in {}: {err}",
                original_path.display(),
                target.display()
            )
        })?;
        previous_path = Some(original_path.to_string_lossy().into_owned());
        final_path = target;
    }

    let old_lrc_path = original_path.with_extension("lrc");
    let sidecar_path = if request.sidecar_lyrics {
        match non_empty(&values.lyrics) {
            Some(lyrics) => {
                let lrc_path = final_path.with_extension("lrc");
                let content = format!(
                    "[ti:{}]\n[ar:{}]\n[al:{}]\n\n{}",
                    non_empty(&values.title).unwrap_or(""),
                    non_empty(&values.artist).unwrap_or(""),
                    non_empty(&values.album).unwrap_or(""),
                    lyrics
                );
                fs::write(&lrc_path, content).map_err(|err| {
                    format!(
                        "Impossibile scrivere il file testi {}: {err}",
                        lrc_path.display()
                    )
                })?;
                if final_path != original_path && old_lrc_path != lrc_path && old_lrc_path.is_file()
                {
                    let _ = fs::remove_file(&old_lrc_path);
                }
                Some(lrc_path.to_string_lossy().into_owned())
            }
            None => None,
        }
    } else {
        None
    };

    // When the audio file is renamed, keep an existing sidecar file associated with it.
    if final_path != original_path {
        let new_lrc_path = final_path.with_extension("lrc");
        if old_lrc_path != new_lrc_path && old_lrc_path.is_file() && !new_lrc_path.exists() {
            let _ = fs::rename(&old_lrc_path, &new_lrc_path);
        }
    }

    let track = read_track_info(&final_path)?;
    Ok(ApplyResult {
        track,
        written_fields,
        backup_path,
        sidecar_path,
        previous_path,
        id3v1_written,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::artwork::data_url_from_bytes;
    use image::{ImageBuffer, Rgb};
    use lofty::file::AudioFile;
    use std::io::Cursor;

    fn fixture_path(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests")
            .join("fixtures")
            .join(name)
    }

    fn copy_fixture(name: &str, dir: &Path) -> PathBuf {
        let destination = dir.join(name);
        fs::copy(fixture_path(name), &destination).unwrap();
        destination
    }

    fn png_data_url(size: u32) -> String {
        let image: ImageBuffer<Rgb<u8>, Vec<u8>> =
            ImageBuffer::from_pixel(size, size, Rgb([200, 40, 40]));
        let mut bytes = Vec::new();
        image
            .write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Png)
            .unwrap();
        data_url_from_bytes(&bytes, "image/png")
    }

    fn add_mp3_hidden_tags(path: &Path) {
        let mut file = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)
            .unwrap();
        let mut mpeg = MpegFile::read_from(&mut file, ParseOptions::new()).unwrap();
        if mpeg.id3v2().is_none() {
            mpeg.set_id3v2(lofty::id3::v2::Id3v2Tag::new());
        }
        {
            let tag = mpeg.id3v2_mut().expect("ID3v2 tag");
            tag.insert_user_text("compatible_brands".into(), "M4A ".into());
            tag.insert_user_text("major_brand".into(), "isom".into());
            tag.insert_user_text("ALBUMARTIST".into(), "Displayed Album Artist".into());
            tag.insert_user_text("EMPTY_HIDDEN".into(), "   ".into());
        }
        drop(file);
        mpeg.save_to_path(path, WriteOptions::default()).unwrap();
    }

    fn add_flac_hidden_tags(path: &Path) {
        let mut file = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)
            .unwrap();
        let mut flac = FlacFile::read_from(&mut file, ParseOptions::new()).unwrap();
        {
            let comments = flac.vorbis_comments_mut().expect("Vorbis comments");
            comments.insert("compatible_brands".into(), "M4A ".into());
            comments.insert("major_brand".into(), "isom".into());
            comments.insert("ENCODER".into(), "HiddenEncoder".into());
            comments.insert("EMPTY_HIDDEN".into(), "   ".into());
            comments.insert("TITLE".into(), "Displayed title".into());
        }
        drop(file);
        flac.save_to_path(path, WriteOptions::default()).unwrap();
    }

    fn extra_value<'a>(extras: &'a [ExtraTag], key: &str) -> Option<&'a str> {
        extras
            .iter()
            .find(|tag| tag.key.eq_ignore_ascii_case(key))
            .map(|tag| tag.value.as_str())
    }

    #[test]
    fn exposes_non_empty_hidden_tags_for_mp3_and_flac() {
        let dir = tempfile::tempdir().unwrap();

        let mp3 = copy_fixture("sample.mp3", dir.path());
        add_mp3_hidden_tags(&mp3);
        let tags = read_track_info(&mp3).unwrap().tags;
        assert_eq!(
            extra_value(&tags.extra_tags, "compatible_brands"),
            Some("M4A")
        );
        assert_eq!(extra_value(&tags.extra_tags, "major_brand"), Some("isom"));
        assert_eq!(extra_value(&tags.extra_tags, "TSSE"), Some("Lavf61.7.103"));
        assert_eq!(extra_value(&tags.extra_tags, "EMPTY_HIDDEN"), None);
        assert_eq!(extra_value(&tags.extra_tags, "ALBUMARTIST"), None);
        assert_eq!(tags.album_artist.as_deref(), Some("Displayed Album Artist"));

        let flac = copy_fixture("sample.flac", dir.path());
        add_flac_hidden_tags(&flac);
        let tags = read_track_info(&flac).unwrap().tags;
        assert_eq!(
            extra_value(&tags.extra_tags, "compatible_brands"),
            Some("M4A")
        );
        assert_eq!(extra_value(&tags.extra_tags, "major_brand"), Some("isom"));
        assert_eq!(
            extra_value(&tags.extra_tags, "ENCODER"),
            Some("HiddenEncoder")
        );
        assert_eq!(extra_value(&tags.extra_tags, "EMPTY_HIDDEN"), None);
        assert_eq!(extra_value(&tags.extra_tags, "TITLE"), None);
        assert_eq!(tags.title.as_deref(), Some("Displayed title"));
    }

    #[test]
    fn full_overwrite_removes_hidden_tags() {
        let dir = tempfile::tempdir().unwrap();

        for name in ["sample.mp3", "sample.flac"] {
            let path = copy_fixture(name, dir.path());
            if name.ends_with(".mp3") {
                add_mp3_hidden_tags(&path);
            } else {
                add_flac_hidden_tags(&path);
            }
            let before = read_track_info(&path).unwrap().tags;
            assert!(
                extra_value(&before.extra_tags, "compatible_brands").is_some(),
                "{name} should expose compatible_brands before writing"
            );

            apply_tags(&full_request(&path, png_data_url(64))).unwrap();

            let after = read_track_info(&path).unwrap().tags;
            assert!(
                after.extra_tags.is_empty(),
                "{name} should have no hidden tags left: {:?}",
                after.extra_tags
            );
        }
    }

    #[test]
    fn partial_write_preserves_hidden_tags() {
        let dir = tempfile::tempdir().unwrap();

        for name in ["sample.mp3", "sample.flac"] {
            let path = copy_fixture(name, dir.path());
            if name.ends_with(".mp3") {
                add_mp3_hidden_tags(&path);
            } else {
                add_flac_hidden_tags(&path);
            }

            let request = ApplyTagsRequest {
                path: path.to_string_lossy().into_owned(),
                fields: vec!["title".into()],
                values: TagValues {
                    title: Some("Partially updated".into()),
                    ..TagValues::default()
                },
                artwork_data_url: None,
                artwork_size: 64,
                remove_unselected_tags: false,
                backup: false,
                sidecar_lyrics: false,
                rename_file_name: None,
                write_id3v1: false,
            };
            let result = apply_tags(&request).unwrap();
            assert_eq!(
                result.track.tags.title.as_deref(),
                Some("Partially updated")
            );
            assert_eq!(
                extra_value(&result.track.tags.extra_tags, "compatible_brands"),
                Some("M4A"),
                "{name} should keep compatible_brands on partial writes"
            );
            assert_eq!(
                extra_value(&result.track.tags.extra_tags, "major_brand"),
                Some("isom"),
                "{name} should keep major_brand on partial writes"
            );
        }
    }

    fn full_request(path: &Path, artwork: String) -> ApplyTagsRequest {
        ApplyTagsRequest {
            path: path.to_string_lossy().into_owned(),
            fields: vec![
                "title",
                "artist",
                "album",
                "albumArtist",
                "trackNumber",
                "trackTotal",
                "discNumber",
                "discTotal",
                "year",
                "genre",
                "composer",
                "comment",
                "lyrics",
                "isrc",
                "artwork",
            ]
            .into_iter()
            .map(str::to_string)
            .collect(),
            values: TagValues {
                title: Some("Bohemian Rhapsody".into()),
                artist: Some("Queen".into()),
                album: Some("A Night at the Opera".into()),
                album_artist: Some("Queen".into()),
                track_number: Some("11".into()),
                track_total: Some("12".into()),
                disc_number: Some("1".into()),
                disc_total: Some("1".into()),
                year: Some("1975".into()),
                genre: Some("Rock".into()),
                composer: Some("Freddie Mercury".into()),
                comment: Some("Test comment".into()),
                lyrics: Some("[Verse 1]\nIs this the real life?".into()),
                isrc: Some("GBUM71029604".into()),
            },
            artwork_data_url: Some(artwork),
            artwork_size: 64,
            remove_unselected_tags: true,
            backup: true,
            sidecar_lyrics: true,
            rename_file_name: None,
            write_id3v1: false,
        }
    }

    #[test]
    fn writes_and_reads_all_tags_mp3() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.mp3", dir.path());
        let request = full_request(&path, png_data_url(64));
        let result = apply_tags(&request).unwrap();

        assert!(
            result
                .backup_path
                .as_ref()
                .is_some_and(|p| Path::new(p).exists())
        );
        assert!(
            result
                .sidecar_path
                .as_ref()
                .is_some_and(|p| Path::new(p).exists())
        );
        assert!(result.written_fields.contains(&"lyrics".to_string()));
        assert!(result.written_fields.contains(&"artwork".to_string()));

        let tags = read_track_info(&path).unwrap().tags;
        assert_eq!(tags.title.as_deref(), Some("Bohemian Rhapsody"));
        assert_eq!(tags.artist.as_deref(), Some("Queen"));
        assert_eq!(tags.album.as_deref(), Some("A Night at the Opera"));
        assert_eq!(tags.album_artist.as_deref(), Some("Queen"));
        assert_eq!(tags.track_number, Some(11));
        assert_eq!(tags.track_total, Some(12));
        assert_eq!(tags.disc_number, Some(1));
        assert_eq!(tags.disc_total, Some(1));
        assert_eq!(tags.year.as_deref(), Some("1975"));
        assert_eq!(tags.genre.as_deref(), Some("Rock"));
        assert_eq!(tags.composer.as_deref(), Some("Freddie Mercury"));
        assert_eq!(tags.comment.as_deref(), Some("Test comment"));
        assert_eq!(tags.isrc.as_deref(), Some("GBUM71029604"));
        assert!(
            tags.lyrics
                .as_deref()
                .unwrap()
                .contains("Is this the real life?")
        );
        assert!(tags.has_artwork);
        assert_eq!(tags.artwork_mime.as_deref(), Some("image/png"));
        assert!(tags.artwork_bytes.unwrap() > 0);

        let lrc = fs::read_to_string(path.with_extension("lrc")).unwrap();
        assert!(lrc.contains("[ti:Bohemian Rhapsody]"));
        assert!(lrc.contains("Is this the real life?"));
    }

    #[test]
    fn writes_and_reads_all_tags_flac() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.flac", dir.path());
        let request = full_request(&path, png_data_url(64));
        let result = apply_tags(&request).unwrap();

        assert!(result.written_fields.contains(&"lyrics".to_string()));
        assert!(result.written_fields.contains(&"artwork".to_string()));

        let tags = read_track_info(&path).unwrap().tags;
        assert_eq!(tags.title.as_deref(), Some("Bohemian Rhapsody"));
        assert_eq!(tags.artist.as_deref(), Some("Queen"));
        assert_eq!(tags.album.as_deref(), Some("A Night at the Opera"));
        assert_eq!(tags.album_artist.as_deref(), Some("Queen"));
        assert_eq!(tags.track_number, Some(11));
        assert_eq!(tags.track_total, Some(12));
        assert_eq!(tags.year.as_deref(), Some("1975"));
        assert_eq!(tags.genre.as_deref(), Some("Rock"));
        assert_eq!(tags.composer.as_deref(), Some("Freddie Mercury"));
        assert_eq!(tags.isrc.as_deref(), Some("GBUM71029604"));
        assert!(
            tags.lyrics
                .as_deref()
                .unwrap()
                .contains("Is this the real life?")
        );
        assert!(tags.has_artwork);
        assert_eq!(tags.artwork_mime.as_deref(), Some("image/png"));
    }

    #[test]
    fn removes_unselected_tags_when_requested() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.flac", dir.path());
        apply_tags(&full_request(&path, png_data_url(64))).unwrap();

        let request = ApplyTagsRequest {
            path: path.to_string_lossy().into_owned(),
            fields: vec!["title".into(), "artist".into()],
            values: TagValues {
                title: Some("New Title".into()),
                artist: Some("New Artist".into()),
                ..TagValues::default()
            },
            artwork_data_url: None,
            artwork_size: 64,
            remove_unselected_tags: true,
            backup: false,
            sidecar_lyrics: false,
            rename_file_name: None,
            write_id3v1: false,
        };
        let result = apply_tags(&request).unwrap();
        let tags = result.track.tags;

        assert_eq!(tags.title.as_deref(), Some("New Title"));
        assert_eq!(tags.artist.as_deref(), Some("New Artist"));
        assert_eq!(tags.album, None);
        assert_eq!(tags.genre, None);
        assert_eq!(tags.lyrics, None);
        assert_eq!(tags.track_number, None);
        assert!(!tags.has_artwork);
    }

    #[test]
    fn preserves_unselected_tags_when_not_removing() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.mp3", dir.path());
        apply_tags(&full_request(&path, png_data_url(64))).unwrap();

        let request = ApplyTagsRequest {
            path: path.to_string_lossy().into_owned(),
            fields: vec!["title".into()],
            values: TagValues {
                title: Some("Only Title Changed".into()),
                ..TagValues::default()
            },
            artwork_data_url: None,
            artwork_size: 64,
            remove_unselected_tags: false,
            backup: false,
            sidecar_lyrics: false,
            rename_file_name: None,
            write_id3v1: false,
        };
        let tags = apply_tags(&request).unwrap().track.tags;

        assert_eq!(tags.title.as_deref(), Some("Only Title Changed"));
        assert_eq!(tags.artist.as_deref(), Some("Queen"));
        assert_eq!(tags.album.as_deref(), Some("A Night at the Opera"));
        assert!(tags.has_artwork);
    }

    #[test]
    fn accepts_artwork_with_any_dimensions() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.flac", dir.path());
        // Request artwork_size is 64, but Apple may return a different size.
        let mut request = full_request(&path, png_data_url(48));
        request.artwork_size = 64;
        let result = apply_tags(&request).unwrap();
        assert!(result.track.tags.has_artwork);
        assert_eq!(result.track.tags.artwork_mime.as_deref(), Some("image/png"));
    }

    #[test]
    fn rejects_invalid_artwork_without_modifying_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.flac", dir.path());
        let original = fs::read(&path).unwrap();
        let request = full_request(&path, "data:image/png;base64,bm90LWFuLWltYWdl".to_string());
        let error = apply_tags(&request).unwrap_err();
        assert!(error.contains("immagine valida") || error.contains("Copertina"));
        assert_eq!(fs::read(&path).unwrap(), original);
    }

    #[test]
    fn sidecar_only_removes_embedded_lyrics_and_writes_lrc() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.flac", dir.path());
        apply_tags(&full_request(&path, png_data_url(64))).unwrap();
        assert!(read_track_info(&path).unwrap().tags.lyrics.is_some());

        let request = ApplyTagsRequest {
            path: path.to_string_lossy().into_owned(),
            fields: vec!["title".into()],
            values: TagValues {
                title: Some("Bohemian Rhapsody".into()),
                lyrics: Some("Only in the sidecar".into()),
                ..TagValues::default()
            },
            artwork_data_url: None,
            artwork_size: 64,
            remove_unselected_tags: false,
            backup: false,
            sidecar_lyrics: true,
            rename_file_name: None,
            write_id3v1: false,
        };
        let result = apply_tags(&request).unwrap();
        assert_eq!(result.track.tags.lyrics, None);
        assert!(result.track.tags.title.is_some());
        let sidecar = result.sidecar_path.expect("sidecar path");
        let content = fs::read_to_string(&sidecar).unwrap();
        assert!(content.contains("Only in the sidecar"));
    }

    #[test]
    fn rejects_invalid_numeric_field() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.mp3", dir.path());
        let mut request = full_request(&path, png_data_url(64));
        request.values.track_number = Some("not-a-number".into());
        let error = apply_tags(&request).unwrap_err();
        assert!(error.contains("trackNumber"));
    }
    #[test]
    fn writes_id3v1_tag_for_mp3_when_requested() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.mp3", dir.path());
        let mut request = full_request(&path, png_data_url(64));
        request.write_id3v1 = true;
        let result = apply_tags(&request).unwrap();

        assert!(result.id3v1_written);
        assert_eq!(result.previous_path, None);

        let tagged = lofty::read_from_path(&path).unwrap();
        assert!(tagged.tag_types().any(|t| t == TagType::Id3v2));
        assert!(tagged.tag_types().any(|t| t == TagType::Id3v1));
        let id3v1 = tagged.tag(TagType::Id3v1).expect("ID3v1 tag");
        assert_eq!(id3v1.title().as_deref(), Some("Bohemian Rhapsody"));
        assert_eq!(id3v1.artist().as_deref(), Some("Queen"));
        assert_eq!(id3v1.album().as_deref(), Some("A Night at the Opera"));
        assert_eq!(id3v1.date().map(|date| date.year), Some(1975));
        assert_eq!(id3v1.comment().as_deref(), Some("Test comment"));
        assert_eq!(id3v1.track(), Some(11));
        assert_eq!(id3v1.genre().as_deref(), Some("Rock"));

        // The primary ID3v2 tag and the audio payload remain valid.
        let tags = result.track.tags;
        assert_eq!(tags.title.as_deref(), Some("Bohemian Rhapsody"));
        assert_eq!(tags.isrc.as_deref(), Some("GBUM71029604"));
        assert!(tags.has_artwork);
    }

    #[test]
    fn replaces_existing_id3v1_on_reapply_and_tolerates_long_or_non_latin_text() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.mp3", dir.path());
        let mut request = full_request(&path, png_data_url(64));
        request.write_id3v1 = true;
        apply_tags(&request).unwrap();

        let mut second = ApplyTagsRequest {
            path: path.to_string_lossy().into_owned(),
            fields: vec!["title".into(), "artist".into(), "genre".into()],
            values: TagValues {
                title: Some("Titolo molto lungo che supera i trenta caratteri 日本語".into()),
                artist: Some("Artista".into()),
                genre: Some("Rock".into()),
                ..TagValues::default()
            },
            artwork_data_url: None,
            artwork_size: 64,
            remove_unselected_tags: true,
            backup: false,
            sidecar_lyrics: false,
            rename_file_name: None,
            write_id3v1: true,
        };
        let result = apply_tags(&second).unwrap();
        assert!(result.id3v1_written);
        let tagged = lofty::read_from_path(&path).unwrap();
        assert_eq!(
            tagged.tag_types().filter(|t| *t == TagType::Id3v1).count(),
            1
        );
        let id3v1 = tagged.tag(TagType::Id3v1).expect("ID3v1 tag");
        assert!(
            id3v1
                .title()
                .is_some_and(|title| title.starts_with("Titolo molto lungo"))
        );
        assert_eq!(id3v1.artist().as_deref(), Some("Artista"));
        assert_eq!(id3v1.genre().as_deref(), Some("Rock"));
        let bytes = fs::read(&path).unwrap();
        assert_eq!(&bytes[bytes.len() - 128..bytes.len() - 125], b"TAG");
        // The primary ID3v2 title is still the full, untruncated UTF-8 value.
        assert!(second.values.title.take().unwrap().contains("日本語"));
        assert!(result.track.tags.title.unwrap().contains("日本語"));
    }

    #[test]
    fn skips_id3v1_for_flac_and_when_disabled() {
        let dir = tempfile::tempdir().unwrap();
        let flac = copy_fixture("sample.flac", dir.path());
        let mut flac_request = full_request(&flac, png_data_url(64));
        flac_request.write_id3v1 = true;
        let flac_result = apply_tags(&flac_request).unwrap();
        assert!(!flac_result.id3v1_written);
        assert!(!flac_result.track.path.ends_with(".mp3"));

        let mp3 = copy_fixture("sample.mp3", dir.path());
        let request = full_request(&mp3, png_data_url(64));
        assert!(!request.write_id3v1);
        let mp3_result = apply_tags(&request).unwrap();
        assert!(!mp3_result.id3v1_written);
        let tagged = lofty::read_from_path(&mp3).unwrap();
        assert!(!tagged.tag_types().any(|t| t == TagType::Id3v1));
        let bytes = fs::read(&mp3).unwrap();
        assert!(bytes.len() < 128 || &bytes[bytes.len() - 128..bytes.len() - 125] != b"TAG");
    }

    #[test]
    fn renames_file_after_writing_and_updates_paths() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.mp3", dir.path());
        let new_name = "Queen - A Night at the Opera - Bohemian Rhapsody.mp3";
        let mut request = full_request(&path, png_data_url(64));
        request.rename_file_name = Some(new_name.to_string());
        let result = apply_tags(&request).unwrap();

        let target = dir.path().join(new_name);
        assert!(!path.exists());
        assert!(target.exists());
        assert_eq!(
            result.previous_path.as_deref(),
            Some(path.to_string_lossy().as_ref())
        );
        assert_eq!(result.track.path, target.to_string_lossy());
        assert_eq!(result.track.file_name, new_name);
        assert_eq!(
            result.track.tags.title.as_deref(),
            Some("Bohemian Rhapsody")
        );

        // Backup stays next to the original file name; sidecar follows the new name.
        let backup = result.backup_path.expect("backup path");
        assert_eq!(PathBuf::from(&backup), dir.path().join("sample.mp3.bak"));
        assert!(Path::new(&backup).is_file());
        let sidecar = result.sidecar_path.expect("sidecar path");
        assert_eq!(PathBuf::from(&sidecar), target.with_extension("lrc"));
        assert!(Path::new(&sidecar).is_file());
        assert!(!path.with_extension("lrc").exists());
    }

    #[test]
    fn rename_moves_existing_sidecar() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.flac", dir.path());
        let old_lrc = path.with_extension("lrc");
        fs::write(&old_lrc, "[ti:Old]\n\nExisting lyrics").unwrap();

        let request = ApplyTagsRequest {
            path: path.to_string_lossy().into_owned(),
            fields: vec!["title".into()],
            values: TagValues {
                title: Some("New Title".into()),
                ..TagValues::default()
            },
            artwork_data_url: None,
            artwork_size: 64,
            remove_unselected_tags: false,
            backup: false,
            sidecar_lyrics: false,
            rename_file_name: Some("Renamed Flac.flac".into()),
            write_id3v1: false,
        };
        let result = apply_tags(&request).unwrap();

        let target = dir.path().join("Renamed Flac.flac");
        assert!(target.exists());
        assert!(!path.exists());
        assert!(!old_lrc.exists());
        let new_lrc = target.with_extension("lrc");
        assert_eq!(
            fs::read_to_string(&new_lrc).unwrap(),
            "[ti:Old]\n\nExisting lyrics"
        );
        assert_eq!(result.track.file_name, "Renamed Flac.flac");
    }

    #[test]
    fn rejects_unsafe_or_existing_rename_without_modifying_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = copy_fixture("sample.mp3", dir.path());
        let original = fs::read(&path).unwrap();

        for bad_name in ["../escape.mp3", "sub/song.mp3", ".", "..", "other.txt", ""] {
            let mut request = full_request(&path, png_data_url(64));
            request.rename_file_name = Some(bad_name.to_string());
            assert!(
                apply_tags(&request).is_err(),
                "expected error for {bad_name:?}"
            );
            assert_eq!(fs::read(&path).unwrap(), original);
            assert!(!dir.path().join("sample.mp3.bak").exists());
        }

        let taken = dir.path().join("taken.mp3");
        fs::write(&taken, b"keep me").unwrap();
        let mut request = full_request(&path, png_data_url(64));
        request.rename_file_name = Some("taken.mp3".into());
        let error = apply_tags(&request).unwrap_err();
        assert!(error.contains("Esiste già"));
        assert_eq!(fs::read(&path).unwrap(), original);
        assert_eq!(fs::read(&taken).unwrap(), b"keep me");
        assert!(!dir.path().join("sample.mp3.bak").exists());
    }
}
