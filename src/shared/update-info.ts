/**
 * Shape of the update check shared by the server route and the in-app
 * update prompt. Keep this dependency-free so both the Node server and the
 * browser bundle can import it.
 */

export type UpdateAssetPlatform = 'windows' | 'linux' | 'macos' | 'other';

export type UpdateAssetKind = 'installer' | 'portable' | 'appimage' | 'package' | 'archive' | 'other';

export interface UpdateAssetInfo {
  name: string;
  url: string;
  size: number;
  platform: UpdateAssetPlatform;
  kind: UpdateAssetKind;
}

export interface UpdateCheckInfo {
  /** Version this installation is running (from package.json). */
  currentVersion: string;
  /** Version of the latest published release, when it could be resolved. */
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseName?: string | null;
  notes?: string | null;
  publishedAt?: string | null;
  assets: UpdateAssetInfo[];
  checkedAt: string;
  /** Present when the update service could not be reached. */
  error?: string;
}
