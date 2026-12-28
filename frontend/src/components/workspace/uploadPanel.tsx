"use client";

import { useRef, useState } from "react";
import { FileText, X } from "lucide-react";
import { useDispatch } from "react-redux";
import { toast } from "sonner";
import { createChatHandler, createSampleHandler } from "@/store/slices/chatSlice";
import { AppDispatch } from "@/store/store";
import { Button } from "../ui/button";

const MAX_FILES = 2;
const MAX_BYTES = 10 * 1024 * 1024;

function UploadPanel() {
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const dispatch = useDispatch<AppDispatch>();

  const add = (chosen: File[]) => {
    const next = [...files];
    for (const file of chosen) {
      if (!/\.(pdf|docx|txt|jpe?g|png|webp|tiff?)$/i.test(file.name)) toast.error(`"${file.name}" is not a PDF, DOCX, TXT or photo file`);
      else if (file.size > MAX_BYTES) toast.error(`"${file.name}" is larger than 10 MB`);
      else if (next.some((f) => f.name === file.name)) toast.error(`"${file.name}" is already added`);
      else if (next.length === MAX_FILES) toast.error("You can add at most 2 files");
      else next.push(file);
    }
    setFiles(next);
  };

  const start = () => {
    const form = new FormData();
    form.append("title", files[0].name.replace(/\.\w+$/, ""));
    files.forEach((file) => form.append("documents", file));
    dispatch(createChatHandler(form));
  };

  return (
    <div className="flex flex-1 items-start justify-center overflow-y-auto p-5 sm:pt-[12vh]">
      <div className="w-full max-w-xl">
        <h1 className="display text-5xl sm:text-6xl">
          What are you <em>about to sign?</em>
        </h1>
        <p className="mt-4 text-lg text-muted-foreground">
          Add one file to review it, or two versions to compare them as well.
        </p>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            add([...e.dataTransfer.files]);
          }}
          className={`mt-8 rounded-xl border-2 border-dashed border-input p-6 transition-colors sm:p-8 ${dragging ? "border-foreground bg-primary" : "bg-paper"}`}
        >
          {files.length > 0 && (
            <ul className="mb-6 divide-y-2 border-y-2">
              {files.map((file, i) => (
                <li key={file.name} className="flex items-center gap-3 py-2.5 text-sm">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  {files.length > 1 && (
                    <span className="text-muted-foreground">{i ? "New version" : "Old version"}</span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setFiles(files.filter((f) => f !== file))}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {files.length > 0 && <Button onClick={start}>Open</Button>}
            {files.length < MAX_FILES && (
              <Button variant={files.length ? "outline" : "default"} onClick={() => picker.current?.click()}>
                {files.length ? "Add the other version" : "Choose files"}
              </Button>
            )}
            <span className="text-sm text-muted-foreground">
              or drop them here. PDF, DOCX, TXT, or a clear photo, up to 10 MB each.
            </span>
          </div>
          <input
            ref={picker}
            id="file-picker"
            type="file"
            multiple
            hidden
            accept=".pdf,.docx,.txt,.jpg,.jpeg,.png,.webp,.tif,.tiff"
            onChange={(e) => {
              add([...(e.target.files ?? [])]);
              e.target.value = ""; // lets the same file be chosen again after removing it
            }}
          />
        </div>
        <p className="mt-6 text-muted-foreground">
          No contract at hand?{" "}
          <button
            type="button"
            className="font-semibold text-link underline underline-offset-4"
            onClick={() => dispatch(createSampleHandler())}
          >
            Open the sample
          </button>
        </p>
      </div>
    </div>
  );
}

export default UploadPanel;
