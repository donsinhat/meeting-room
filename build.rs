// Reuse the five bars from web/client/icons.js for the Explorer icon and the title bar.
// The resources stay in OUT_DIR. No network fetches or runtime files.
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

fn icon() -> Vec<u8> {
    let sizes = [16u32, 20, 24, 32, 40, 48, 64, 128, 256];
    let mut header = vec![0, 0, 1, 0, sizes.len() as u8, 0];
    let mut images = vec![];
    for size in sizes {
        let mut pixels = vec![];
        let mut mask = vec![0u8; (size * size.div_ceil(32) * 4) as usize];
        for y in (0..size).rev() {
            for x in 0..size {
                let mut alpha = 0u32;
                let mut accent = 0u32;
                for a in 0..4 {
                    for b in 0..4 {
                        let sx = (4 * x + a) as f64 * 24. / (4 * size) as f64 + 3. / size as f64;
                        let sy = (4 * y + b) as f64 * 24. / (4 * size) as f64 + 3. / size as f64;
                        if ((sx - 12.).abs() - 6.).max(0.).powi(2)
                            + ((sy - 12.).abs() - 6.).max(0.).powi(2)
                            > 36.
                        {
                            continue;
                        }
                        alpha += 1;
                        for (i, h) in [1.75, 4.5, 7.6, 3.9, 2.3].into_iter().enumerate() {
                            let xx = (sx - 12.) - 3.72 * (i as f64 - 2.);
                            if xx.powi(2) + ((sy - 12.).abs() - h).max(0.).powi(2) <= 1.15 * 1.15 {
                                accent += 1
                            }
                        }
                    }
                }
                let mix = |base: u32, fg: u32| {
                    ((base * (alpha - accent) + fg * accent) / alpha.max(1)) as u8
                };
                pixels.extend([
                    mix(33, 255),
                    mix(27, 186),
                    mix(24, 150),
                    (alpha * 255 / 16) as u8,
                ]);
                if alpha == 0 {
                    mask[((size - 1 - y) * size.div_ceil(32) * 4 + x / 8) as usize] |=
                        128 >> (x % 8)
                }
            }
        }
        let mut dib = vec![];
        for v in [
            40,
            size,
            2 * size,
            32 * 65536 + 1,
            0,
            pixels.len() as u32,
            0,
            0,
            0,
            0,
        ] {
            dib.extend(v.to_le_bytes())
        }
        dib.extend(pixels);
        dib.extend(mask);
        header.extend([size as u8, size as u8, 0, 0, 1, 0, 32, 0]);
        header.extend((dib.len() as u32).to_le_bytes());
        header.extend(((6 + sizes.len() * 16 + images.len()) as u32).to_le_bytes());
        images.extend(dib);
    }
    header.extend(images);
    header
}

// Explorer shows this block under Properties > Details. Cargo.toml is the only place to edit.
fn resources() -> String {
    let part = |name: &str| env::var(format!("CARGO_PKG_VERSION_{name}")).unwrap();
    let numbers = format!("{},{},{},0", part("MAJOR"), part("MINOR"), part("PATCH"));
    let version = env::var("CARGO_PKG_VERSION").unwrap();
    format!(
        r#"1 ICON "app.ico"
1 VERSIONINFO
FILEVERSION {numbers}
PRODUCTVERSION {numbers}
FILEOS 0x40004
FILETYPE 0x1
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904B0"
    BEGIN
      VALUE "FileDescription", "Meeting Room"
      VALUE "FileVersion", "{version}"
      VALUE "ProductName", "Meeting Room"
      VALUE "ProductVersion", "{version}"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x409, 1200
  END
END
"#
    )
}

fn resource_compiler() -> PathBuf {
    if let Some(path) = env::var_os("RC") {
        return path.into();
    }
    let kits = env::var_os("ProgramFiles(x86)")
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new("C:/Program Files (x86)").into())
        .join("Windows Kits/10/bin");
    fs::read_dir(kits)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path().join("x64/rc.exe"))
        .filter(|p| p.exists())
        .max()
        .unwrap_or_else(|| "rc.exe".into())
}
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=Cargo.toml");
    println!("cargo:rerun-if-env-changed=RC");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows")
        || env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("msvc")
    {
        return;
    }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("app.ico"), icon()).unwrap();
    fs::write(out.join("app.rc"), resources()).unwrap();
    match Command::new(resource_compiler())
        .current_dir(&out)
        .args(["/nologo", "/fo", "app.res", "app.rc"])
        .status()
    {
        Ok(s) if s.success() => println!(
            "cargo:rustc-link-arg-bins={}",
            out.join("app.res").display()
        ),
        _ => println!(
            "cargo:warning=Windows SDK resource compiler unavailable, default icon will be used"
        ),
    }
}
