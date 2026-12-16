// 첨부 파일 업로드의 공통 부분: 올릴 수 있는 형식인지 보고 POST /api/attachments로 보낸다.
// 올린 파일은 로그인한 회원의 보관함에 쌓인다. 화면(진행률, 목록, 오류 표시)은 부르는 쪽이 그린다.

export interface UploadedAttachment {
  id: number;
  uuid: string;
  originalName: string;
  path: string;
  size: number;
  mimeType: string;
}

// 확장자와 MIME 형식이 둘 다 맞아야 한다. 확장자만 바꾼 파일을 걸러 내기 위해서다.
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "avif", "webp"];
const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/gif", "image/avif", "image/webp"];
const FILE_EXTENSIONS = [...IMAGE_EXTENSIONS, "mp3", "mp4", "webm", "mov", "ogg", "zip"];
const FILE_MIME_TYPES = [
  ...IMAGE_MIME_TYPES,
  "audio/mpeg", "audio/ogg",
  "video/mp4", "video/webm", "video/quicktime",
  "application/zip",
];

export const IMAGE_ACCEPT = IMAGE_MIME_TYPES.join(",");

export function isUploadable(file: File, imageOnly = false): boolean {
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  const extensions = imageOnly ? IMAGE_EXTENSIONS : FILE_EXTENSIONS;
  const mimeTypes = imageOnly ? IMAGE_MIME_TYPES : FILE_MIME_TYPES;
  return extensions.includes(extension) && mimeTypes.includes(file.type);
}

// 실패하면 Error를 던진다.
export async function uploadAttachment(file: File): Promise<UploadedAttachment> {
  const formData = new FormData();
  formData.append("file-attachments", file);
  const response = await fetch("/api/attachments", { method: "POST", body: formData });
  if (!response.ok) throw new Error("업로드 실패");
  return response.json();
}
