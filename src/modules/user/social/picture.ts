import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import dayjs from "dayjs";
import sharp from "sharp";

import * as query from "@/modules/user/actions/social.query";
import { updateProfileImage } from "@/modules/user/actions/user.query";

// 사진 때문에 가입이 오래 붙잡히지 않게 하는 한도.
const DOWNLOAD_TIMEOUT_MS = 5_000;
// 제공자의 프로필 사진은 수백 KB를 넘지 않는다. 그보다 훨씬 큰 응답은 사진이 아닌 것으로 보고 받지 않는다.
const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024;
// 프로필 이미지가 가장 크게 쓰이는 자리(회원 정보 화면)에 충분한 크기.
const PICTURE_SIZE = 512;
const WEBP_QUALITY = 85;

async function download(url: string, fetcher: typeof fetch) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`사진 응답 실패 (${response.status})`);
  if (Number(response.headers.get("content-length")) > MAX_DOWNLOAD_BYTES) throw new Error("사진이 너무 큼");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_DOWNLOAD_BYTES) throw new Error("사진이 너무 큼");
  return buffer;
}

// 제공자의 프로필 사진을 내려받아 새 회원의 프로필 이미지로 둔다.
// 제공자의 주소는 만료되거나 바뀌므로 주소를 저장하지 않고 파일을 보관함에 둔다. 회원이 올린 파일과 같은 자리·같은 기록이라
// 보관함에서 보이고 지울 수 있으며, 프로필 이미지로 지정된 동안 누구나 볼 수 있다(attachment/lib/access.ts).
// 사진은 가입의 조건이 아니다. 어느 단계에서 실패해도 던지지 않고 프로필 이미지 없이 둔다.
export async function saveProfilePicture(userId: number, providerKey: string, url: string | null | undefined, fetcher: typeof fetch = fetch) {
  // 주소는 제공자의 API가 TLS로 준 값이다. https가 아닌 주소는 받는 동안 바뀔 수 있어 쓰지 않는다.
  if (!url || !url.startsWith("https://")) return;

  let filePath: string | null = null;
  let dbPath: string | null = null;
  try {
    // 받은 바이트를 그대로 두지 않고 다시 그린다. 이미지가 아니면 여기서 실패하고, 움직이는 그림은 첫 장면만 남는다.
    const image = await sharp(await download(url, fetcher), { animated: false })
      .rotate()
      .resize({ width: PICTURE_SIZE, height: PICTURE_SIZE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();

    // 업로드 API(src/app/api/attachments/route.ts)와 같은 자리에 둔다.
    const uuid = randomUUID();
    const fileName = `${uuid}.webp`;
    const datePath = dayjs().format("YYYY/MM");
    const directory = path.join(/* turbopackIgnore: true */ process.cwd(), "storage", "uploads", String(userId), datePath);
    await mkdir(directory, { recursive: true });
    filePath = path.join(directory, fileName);
    await writeFile(filePath, image);

    dbPath = `/storage/uploads/${userId}/${datePath}/${fileName}`;
    await query.createAttachment({
      uuid, fileName, originalName: `${providerKey}-profile.webp`, mimeType: "image/webp", size: image.byteLength, path: dbPath, userId,
    });
    await updateProfileImage(userId, dbPath);
  } catch (error) {
    console.error(`Social Login Picture Error (${providerKey}):`, error);
    // 프로필에 걸리지 못한 파일과 기록은 남기지 않는다.
    if (dbPath) await query.deleteAttachmentsByPath(dbPath).catch(() => {});
    if (filePath) await unlink(filePath).catch(() => {});
  }
}
