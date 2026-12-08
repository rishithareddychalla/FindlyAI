import { ImagePlus, Trash2 } from 'lucide-react';
import React, { useRef } from 'react';

interface ImageUploaderProps {
  files: File[];
  onChange: (files: File[]) => void;
  maxFiles?: number;
}

export function ImageUploader({ files, onChange, maxFiles = 5 }: ImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    const valid = selected.filter(
      (f) => ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(f.type) && f.size <= 10 * 1024 * 1024
    );
    const merged = [...files, ...valid].slice(0, maxFiles);
    onChange(merged);
    if (inputRef.current) inputRef.current.value = '';
  };

  const removeAt = (index: number) => {
    onChange(files.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
        className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border hover:border-primary/60 bg-surface/40 p-6 cursor-pointer transition-colors text-center"
      >
        <ImagePlus className="h-8 w-8 text-primary mb-2" />
        <p className="text-sm font-medium">Upload item photographs (up to {maxFiles})</p>
        <p className="text-xs text-muted-foreground mt-1">JPEG, PNG, or WebP up to 10MB each. Analysed by OpenCLIP + Gemini Vision.</p>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          multiple
          className="hidden"
          onChange={handleSelect}
        />
      </div>

      {files.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
          {files.map((file, idx) => {
            const previewUrl = URL.createObjectURL(file);
            return (
              <div key={`${file.name}-${idx}`} className="relative group rounded-lg overflow-hidden border border-border bg-surface aspect-square">
                <img src={previewUrl} alt={file.name} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => removeAt(idx)}
                  aria-label={`Remove ${file.name}`}
                  className="absolute top-1.5 right-1.5 rounded-md bg-black/70 p-1.5 text-white opacity-90 hover:bg-rose-600 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
