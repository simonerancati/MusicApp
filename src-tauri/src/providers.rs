use crate::apple;
use crate::deezer;
use crate::models::MetadataTrack;
use reqwest::Client;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MetadataProvider {
    Apple,
    Deezer,
}

impl MetadataProvider {
    pub fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "apple" | "apple_music" | "itunes" => Ok(Self::Apple),
            "deezer" => Ok(Self::Deezer),
            other => Err(format!(
                "Provider dei dati non supportato: \"{other}\". Scegli Apple Music o Deezer."
            )),
        }
    }

    /// Infer the provider from an artwork URL (used when older callers omit it).
    pub fn detect_from_url(url: &str) -> Self {
        if url.contains("dzcdn.net") || url.contains("deezer.com") {
            Self::Deezer
        } else {
            Self::Apple
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn search_metadata(
    client: &Client,
    provider: MetadataProvider,
    query: &str,
    country: &str,
    limit: u32,
    title: Option<&str>,
    artist: Option<&str>,
) -> Result<Vec<MetadataTrack>, String> {
    match provider {
        MetadataProvider::Apple => {
            apple::search_apple_music_with_hints(client, query, country, limit, title, artist).await
        }
        MetadataProvider::Deezer => deezer::search_deezer(client, query, limit).await,
    }
}

pub fn artwork_url_for(provider: MetadataProvider, url: &str, size: u32) -> String {
    match provider {
        MetadataProvider::Apple => apple::artwork_url_for(url, size),
        MetadataProvider::Deezer => deezer::artwork_url_for(url, size),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_known_providers() {
        assert_eq!(
            MetadataProvider::parse("apple").unwrap(),
            MetadataProvider::Apple
        );
        assert_eq!(
            MetadataProvider::parse(" Apple ").unwrap(),
            MetadataProvider::Apple
        );
        assert_eq!(
            MetadataProvider::parse("deezer").unwrap(),
            MetadataProvider::Deezer
        );
        assert!(MetadataProvider::parse("spotify").is_err());
    }

    #[test]
    fn rewrites_artwork_for_the_selected_provider() {
        let apple = "https://is1-ssl.mzstatic.com/image/thumb/Music/cover.jpg/100x100bb.jpg";
        assert_eq!(
            artwork_url_for(MetadataProvider::Apple, apple, 1500),
            "https://is1-ssl.mzstatic.com/image/thumb/Music/cover.jpg/1500x1500bb.jpg"
        );
        let deezer = "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg";
        assert_eq!(
            artwork_url_for(MetadataProvider::Deezer, deezer, 1500),
            "https://cdn-images.dzcdn.net/images/cover/abc/1500x1500-000000-80-0-0.jpg"
        );
    }

    #[test]
    fn detects_provider_from_artwork_url() {
        assert_eq!(
            MetadataProvider::detect_from_url(
                "https://cdn-images.dzcdn.net/images/cover/a/1000x1000-000000-80-0-0.jpg"
            ),
            MetadataProvider::Deezer
        );
        assert_eq!(
            MetadataProvider::detect_from_url("https://is1-ssl.mzstatic.com/x/100x100bb.jpg"),
            MetadataProvider::Apple
        );
    }
}
