import multer from "multer";
import path from "path";
import { ACCEPTED } from "../utils/fileTypes";
import ErrorHandler from "../utils/errorHandler";

export const MAX_FILES = 2;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: MAX_FILES },
  // Browsers send file names as UTF-8; without this "résumé.pdf" is garbled.
  defParamCharset: "utf8",
  fileFilter: (_req, file, done) => {
    if (ACCEPTED.includes(path.extname(file.originalname).toLowerCase())) {
      done(null, true);
    } else {
      done(new ErrorHandler("Only PDF, DOCX, TXT and photo files are supported", 400));
    }
  },
});

export default upload;
