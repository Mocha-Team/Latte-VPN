import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";

const FEED_URL = "https://api.github.com/repos/Mocha-Team/Latte-VPN/releases?per_page=30";
const TAG = /^android-v(\d+\.\d+\.\d+)$/;
const APK_TYPE = "application/vnd.android.package-archive";

export type AppUpdate = { version: string; url: string };

type Release = { tag_name: string; draft: boolean; assets: { name: string; browser_download_url: string }[] };

function isNewer(candidate: string, current: string): boolean {
  return candidate.localeCompare(current, undefined, { numeric: true }) > 0;
}

export async function findUpdate(): Promise<AppUpdate | null> {
  const current = Constants.expoConfig?.version;
  if (!current) return null;
  const response = await fetch(FEED_URL, { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) return null;
  const releases: Release[] = await response.json();
  let newest: AppUpdate | null = null;
  for (const release of releases) {
    const version = TAG.exec(release.tag_name)?.[1];
    const url = release.assets.find((asset) => asset.name.endsWith(".apk"))?.browser_download_url;
    if (!release.draft && version && url && isNewer(version, newest?.version ?? current)) newest = { version, url };
  }
  return newest;
}

export async function installUpdate({ version, url }: AppUpdate): Promise<void> {
  const apk = await File.downloadFileAsync(url, new File(Paths.cache, `latte-vpn-${version}.apk`), { idempotent: true });
  await apk.preview({ mimeType: APK_TYPE });
}
