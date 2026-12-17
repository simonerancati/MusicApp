use crate::models::ArtworkPayload;
use crate::providers::{MetadataProvider, artwork_url_for};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use reqwest::Client;

const USER_AGENT: &str = "MusicApp/0.1 (Tauri)";

/// Download artwork using the selected provider's URL syntax and keep the
/// returned image as-is. Providers may return dimensions other than requested,
/// and the image returned by the query is the one that must be kept.
pub async fn fetch_artwork(
    client: &Client,
    artwork_url: &str,
    size: u32,
    provider: MetadataProvider,
) -> Result<ArtworkPayload, String> {
    let size = size.clamp(64, 6000);
    let target_url = artwork_url_for(provider, artwork_url, size);

    let response = client
        .get(&target_url)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .send()
        .await
        .map_err(|err| format!("Impossibile scaricare la copertina: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "Il server della copertina ha risposto con stato HTTP {status}."
        ));
    }

    let raw_bytes = response
        .bytes()
        .await
        .map_err(|err| format!("Impossibile leggere la copertina: {err}"))?;

    let image = image::load_from_memory(&raw_bytes)
        .map_err(|err| format!("La copertina scaricata non è un'immagine valida: {err}"))?;

    let mime = match image::guess_format(&raw_bytes) {
        Ok(image::ImageFormat::Png) => "image/png",
        Ok(image::ImageFormat::Jpeg) => "image/jpeg",
        _ => return Err("Formato copertina non supportato (usa JPEG o PNG).".to_string()),
    };

    // Keep the exact bytes returned by the provider query, even when the
    // server answers with different dimensions.
    let data_url = data_url_from_bytes(&raw_bytes, mime);
    Ok(ArtworkPayload {
        data_url,
        mime: mime.to_string(),
        width: image.width(),
        height: image.height(),
        source_url: target_url,
    })
}

pub fn data_url_from_bytes(bytes: &[u8], mime: &str) -> String {
    format!("data:{mime};base64,{}", STANDARD.encode(bytes))
}

/// Decode a `data:<mime>;base64,<data>` URL into `(mime, bytes)`.
pub fn decode_data_url(data_url: &str) -> Result<(String, Vec<u8>), String> {
    let Some(rest) = data_url.strip_prefix("data:") else {
        return Err("Copertina non valida: manca il prefisso data:.".to_string());
    };
    let Some((meta, payload)) = rest.split_once(',') else {
        return Err("Copertina non valida: manca il contenuto.".to_string());
    };
    if !meta.ends_with(";base64") {
        return Err("Copertina non valida: codifica base64 attesa.".to_string());
    }
    let mime = meta.trim_end_matches(";base64").to_string();
    let bytes = STANDARD
        .decode(payload)
        .map_err(|err| format!("Copertina non valida: {err}"))?;
    Ok((mime, bytes))
}

/// Validate that raw artwork bytes are a JPEG or PNG image. Any dimensions are
/// accepted: Apple's `1500x1500bb` endpoint can return a different size.
pub fn validate_artwork_bytes(bytes: &[u8]) -> Result<String, String> {
    let image = image::load_from_memory(bytes)
        .map_err(|err| format!("La copertina non è un'immagine valida: {err}"))?;
    if image.width() == 0 || image.height() == 0 {
        return Err("La copertina non è un'immagine valida.".to_string());
    }
    let mime = match image::guess_format(bytes) {
        Ok(image::ImageFormat::Png) => "image/png",
        Ok(image::ImageFormat::Jpeg) => "image/jpeg",
        _ => return Err("Formato copertina non supportato (usa JPEG o PNG).".to_string()),
    };
    Ok(mime.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};
    use std::io::Cursor;

    fn png_bytes(width: u32, height: u32) -> Vec<u8> {
        let image: ImageBuffer<Rgb<u8>, Vec<u8>> =
            ImageBuffer::from_pixel(width, height, Rgb([20, 120, 220]));
        let mut bytes = Vec::new();
        image
            .write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Png)
            .unwrap();
        bytes
    }

    #[test]
    fn data_url_round_trip() {
        let bytes = vec![1u8, 2, 3, 4];
        let url = data_url_from_bytes(&bytes, "image/jpeg");
        assert!(url.starts_with("data:image/jpeg;base64,"));
        let (mime, decoded) = decode_data_url(&url).unwrap();
        assert_eq!(mime, "image/jpeg");
        assert_eq!(decoded, bytes);
    }

    #[test]
    fn accepts_any_dimensions_returned_by_apple() {
        let square = png_bytes(10, 10);
        assert_eq!(validate_artwork_bytes(&square).unwrap(), "image/png");
        let wide = png_bytes(12, 8);
        assert_eq!(validate_artwork_bytes(&wide).unwrap(), "image/png");
        let tall = png_bytes(7, 13);
        assert_eq!(validate_artwork_bytes(&tall).unwrap(), "image/png");
    }

    #[test]
    fn rejects_invalid_artwork_bytes() {
        assert!(validate_artwork_bytes(b"not an image").is_err());
    }
}
