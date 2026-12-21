// Pure module: shared by server routes and client components.
export type Role = "viewer" | "contributor" | "editor";
export type Action = "read" | "create" | "update" | "delete";

const PERMISSIONS: Record<Role, Action[]> = {
  viewer: ["read"],
  contributor: ["read", "create"],
  editor: ["read", "create", "update", "delete"],
};

export const ROLE_LABEL: Record<Role, string> = {
  viewer: "view only",
  contributor: "view and add",
  editor: "view, add, change and delete",
};

export const can = (role: Role | undefined, action: Action) =>
  !!role && PERMISSIONS[role].includes(action);

export const BIN_TYPES = ["general", "recycling", "organic", "glass"] as const;
export const BIN_STATUSES = ["ok", "full", "damaged"] as const;
export const STATUS_LABEL: Record<string, string> = { ok: "In service", full: "Full", damaged: "Damaged" };
export const STATUS_COLOR: Record<string, string> = { ok: "#2f7d4e", full: "#d9a200", damaged: "#c23b2e" };

export const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export const MIME_KIND: Record<string, "photo" | "video"> = {
  "image/jpeg": "photo",
  "image/png": "photo",
  "image/webp": "photo",
  "video/mp4": "video",
  "video/webm": "video",
  "video/quicktime": "video",
};
export const LIMITS = { photo: 10 * 1024 * 1024, video: 50 * 1024 * 1024 };
