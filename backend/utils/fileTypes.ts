const PHOTOS = [".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff"];
export const ACCEPTED = [".pdf", ".docx", ".txt", ...PHOTOS];

export const CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain; charset=utf-8",
};
