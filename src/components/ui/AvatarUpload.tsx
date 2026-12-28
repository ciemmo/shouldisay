// src/components/ui/AvatarUpload.tsx
// Avatar upload component with preview

"use client";

import { useState, useCallback } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Upload, Image, Trash2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

interface AvatarUploadProps {
  currentUrl: string | null;
  onChange: (url: string | null) => void;
  isLoading?: boolean;
}

export function AvatarUpload({ currentUrl, onChange, isLoading = false }: AvatarUploadProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowedTypes.includes(file.type)) {
      alert("Only JPEG, PNG, WEBP, and GIF images are allowed");
      return;
    }

    // Validate file size (5MB)
    if (file.size > 5 * 1024 * 1024) {
      alert("Image must be smaller than 5MB");
      return;
    }

    setUploading(true);

    try {
      const base64 = await fileToBase64(file);
      setPreview(base64);
      setUploading(false);

      try {
        const response = await fetch("/api/user/avatar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ avatar: base64 }),
        });

        if (response.ok) {
          const data = await response.json();
          onChange(data.avatarUrl);
        } else {
          const errorData = await response.json();
          alert(errorData.error || "Failed to upload avatar");
          setPreview(currentUrl);
        }
      } catch {
        alert("Failed to upload avatar");
        setPreview(currentUrl);
      } finally {
        setUploading(false);
      }
    } catch {
      setUploading(false);
    }

    // Reset file input
    e.target.value = "";
  }, [currentUrl, onChange]);

  const handleRemove = async () => {
    setPreview(null);
    onChange(null);

    try {
      await fetch("/api/user/avatar", {
        method: "DELETE",
      });
    } catch {
      // Ignore errors on remove
    }
  };

  const displayUrl = preview || currentUrl;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        {displayUrl ? (
          <div className="relative">
            <img
              src={displayUrl}
              alt="Avatar"
              className="h-24 w-24 rounded-full object-cover border border-border"
            />
            <button
              onClick={handleRemove}
              disabled={isLoading}
              className="absolute -right-2 -bottom-2 h-6 w-6 rounded-full bg-destructive text-destructive-background flex items-center justify-center text-xs hover:bg-destructive/80 transition-colors"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="h-24 w-24 rounded-full bg-muted flex items-center justify-center border border-dashed border-border">
            <Image className="h-10 w-10 text-muted-foreground" />
          </div>
        )}
        <div className="flex-1">
          <p className="text-sm font-medium">Profile Picture</p>
          <p className="text-xs text-muted-foreground">
            Upload a profile picture (JPEG, PNG, WEBP, or GIF, max 5MB)
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={() => document.getElementById("avatar-file-input")?.click()}
          disabled={isLoading || uploading}
          className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
        >
          {uploading ? (
            <RefreshCw className="h-3 w-3 animate-spin" />
          ) : (
            <Upload className="h-3 w-3" />
          )}
          {uploading ? "Uploading..." : "Choose File"}
        </button>
        <input
          id="avatar-file-input"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={handleFileChange}
        />
      </div>
    </div>
  );
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
}
