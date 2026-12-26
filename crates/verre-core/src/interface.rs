//! The interface of a newer release, served by the running core in place of the one built into it,
//! so a window can move on to it while the agents go on working. Kept in memory only: the release
//! it came with brings the same files once it takes over.

use std::{
    collections::HashMap,
    io::Read,
    path::{Component, Path},
};

use axum::body::Bytes;
use serde::Deserialize;
use verre_agent_api::Result;

use crate::internal;

pub(crate) const MANIFEST: &str = "interface.json";
/// Unpacked. The interface is about 5 MB.
const MAX_SIZE: u64 = 64 * 1024 * 1024;

/// Written by the web build. `contract` is a digest of the messages the interface and the core
/// exchange, so equal contracts mean that one works with the other.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub(crate) struct Manifest {
    pub(crate) version: String,
    pub(crate) contract: String,
}

impl Manifest {
    pub(crate) fn parse(bytes: &[u8]) -> Option<Self> {
        serde_json::from_slice(bytes).ok()
    }
}

#[derive(Debug)]
pub(crate) struct Interface {
    pub(crate) manifest: Manifest,
    files: HashMap<String, Bytes>,
}

impl Interface {
    pub(crate) fn unpack(archive: &[u8]) -> Result<Self> {
        let mut files = HashMap::new();
        let mut left = MAX_SIZE;
        let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(archive));
        for entry in archive.entries().map_err(internal)? {
            let mut entry = entry.map_err(internal)?;
            if !entry.header().entry_type().is_file() {
                continue;
            }
            let path = entry.path().map_err(internal)?.into_owned();
            let name = plain_name(&path)
                .ok_or_else(|| internal(format!("Unexpected file {}", path.display())))?;
            let mut bytes = Vec::new();
            entry
                .by_ref()
                .take(left + 1)
                .read_to_end(&mut bytes)
                .map_err(internal)?;
            left = left
                .checked_sub(bytes.len() as u64)
                .ok_or_else(|| internal("The interface is larger than expected"))?;
            files.insert(name, Bytes::from(bytes));
        }
        let manifest = files
            .get(MANIFEST)
            .and_then(|bytes| Manifest::parse(bytes))
            .filter(|_| files.contains_key("index.html"))
            .ok_or_else(|| internal("The interface is incomplete"))?;
        Ok(Self { manifest, files })
    }

    pub(crate) fn file(&self, name: &str) -> Option<Bytes> {
        self.files.get(name).cloned()
    }
}

fn plain_name(path: &Path) -> Option<String> {
    let mut parts = Vec::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::Normal(part) => parts.push(part.to_str()?),
            _ => return None,
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn pack(files: &[(&str, &str)]) -> Vec<u8> {
        let mut archive = tar::Builder::new(flate2::write::GzEncoder::new(
            Vec::new(),
            flate2::Compression::fast(),
        ));
        for (name, text) in files {
            let mut header = tar::Header::new_gnu();
            header.set_size(text.len() as u64);
            header.set_mode(0o644);
            // `set_path` refuses the names a hostile archive would use.
            header.as_old_mut().name[..name.len()].copy_from_slice(name.as_bytes());
            header.set_cksum();
            archive.append(&header, text.as_bytes()).unwrap();
        }
        archive.into_inner().unwrap().finish().unwrap()
    }

    #[test]
    fn unpacks_a_whole_interface_and_nothing_else() {
        let manifest = (MANIFEST, r#"{"version":"9.0.0","contract":"c"}"#);
        let page = ("./index.html", "page");
        let interface = Interface::unpack(&pack(&[manifest, page, ("assets/a.js", "a")])).unwrap();
        assert_eq!(interface.manifest.version, "9.0.0");
        assert_eq!(interface.file("index.html").unwrap(), "page");
        assert_eq!(interface.file("assets/a.js").unwrap(), "a");
        assert!(interface.file("assets/b.js").is_none());
        for broken in [
            &[manifest][..],
            &[page],
            &[manifest, page, ("../outside", "x")],
            &[manifest, page, ("/etc/outside", "x")],
        ] {
            assert!(Interface::unpack(&pack(broken)).is_err());
        }
        assert!(Interface::unpack(b"no archive").is_err());
    }
}
