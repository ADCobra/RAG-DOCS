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
      if (!/\.(pdf|docx|txt)$/i.test(file.name)) toast.error(`"${file.name}" is not a PDF, DOCX or TXT file`);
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
    <div className="flex flex-1 items-start justify-center overflow-y-auto bg-desk p-5 sm:pt-20">
      <div className="w-full max-w-lg">
        <h1 className="text-2xl font-bold tracking-tight">Add a contract</h1>
        <p className="mt-2 text-muted-foreground">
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
          className={`mt-6 bg-paper p-6 shadow-sm outline-2 outline-dashed ${dragging ? "outline-primary" : "outline-input"}`}
        >
          {files.length > 0 && (
            <ul className="mb-5 divide-y border-y">
              {files.map((file, i) => (
                <li key={file.name} className="flex items-center gap-3 py-2 text-sm">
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
              or drop them here. PDF, DOCX or TXT, up to 10 MB each.
            </span>
          </div>
          <input
            ref={picker}
            id="file-picker"
            type="file"
            multiple
            hidden
            accept=".pdf,.docx,.txt"
            onChange={(e) => {
              add([...(e.target.files ?? [])]);
              e.target.value = ""; // lets the same file be chosen again after removing it
            }}
          />
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          No contract at hand?{" "}
          <button
            type="button"
            className="text-primary underline"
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
