"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function CsvDropZone({ onFile }: { onFile: (text: string) => void }) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    onFile(await file.text());
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-8 text-center transition-colors",
        dragging ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40",
      )}
    >
      <Upload className="h-6 w-6 text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium">Drag and drop a CSV file, or click to browse</p>
      <p className="text-xs text-muted-foreground">One job URL per row — previewed before anything is imported.</p>
      <input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => handleFiles(e.target.files)} />
    </div>
  );
}
