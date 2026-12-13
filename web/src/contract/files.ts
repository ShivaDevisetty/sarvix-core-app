import { z } from "./zod";

/** Largest file accepted, in bytes. Clients hash files in memory before upload. */
export const MAX_FILE_SIZE = 250 * 1024 * 1024;

/**
 * Uploads go straight to the provider in chunks of this size. It is a
 * multiple of both Google's 256 KiB and OneDrive's 320 KiB chunk units.
 */
export const UPLOAD_CHUNK_SIZE = 10 * 1024 * 1024;

export const STORAGE_PROVIDERS = ["google", "onedrive", "dev"] as const;
export const StorageProvider = z.enum(STORAGE_PROVIDERS);
export type StorageProvider = z.infer<typeof StorageProvider>;

export const FILE_CATEGORIES = ["document", "image", "video", "audio", "spreadsheet", "presentation", "archive", "other"] as const;
export const FileCategory = z.enum(FILE_CATEGORIES);
export type FileCategory = z.infer<typeof FileCategory>;

/** Modules whose records can carry attachments. Later phases add theirs here. */
export const LINK_MODULES = ["note", "task", "event", "vault", "id", "workout", "food_entry", "body_entry", "health_report", "trip", "milestone", "transaction", "bill", "debt", "asset"] as const;
/**
 * Uploads attached to these are encrypted on the device first. They are
 * stored as protected files: never listed, searched or previewed in My Files.
 */
export const PROTECTED_MODULES: readonly LinkModule[] = ["vault", "id"];
export const LinkModule = z.enum(LINK_MODULES);
export type LinkModule = z.infer<typeof LinkModule>;

// --- Storage connection -----------------------------------------------------

export const StorageConnection = z
  .object({
    provider: StorageProvider,
    accountEmail: z.string(),
    status: z.enum(["connected", "reconnect"]).describe("reconnect: the provider no longer accepts the saved sign-in"),
    quotaUsed: z.number().int().nullable(),
    quotaTotal: z.number().int().nullable().describe("null when the provider reports no limit"),
    syncedAt: z.iso.datetime().nullable(),
    connectedAt: z.iso.datetime(),
  })
  .openapi("StorageConnection");
export type StorageConnection = z.infer<typeof StorageConnection>;

export const StorageStatus = z
  .object({
    connection: StorageConnection.nullable(),
    providers: z.array(z.object({ id: StorageProvider, available: z.boolean() })).describe("Providers this server is configured for"),
  })
  .openapi("StorageStatus");
export type StorageStatus = z.infer<typeof StorageStatus>;

export const ConnectStorageRequest = z.object({ provider: StorageProvider }).strict().openapi("ConnectStorageRequest");
export const ConnectStorageResponse = z
  .object({ url: z.url().describe("Open in a browser; the provider asks the person to sign in and agree") })
  .openapi("ConnectStorageResponse");

export const SyncResult = z.object({ checked: z.number().int(), missing: z.number().int() }).openapi("SyncResult");

// --- Files and folders ------------------------------------------------------

export const FileLinkRef = z
  .object({ module: LinkModule, recordId: z.string(), title: z.string(), href: z.string() })
  .openapi("FileLinkRef");

export const StoredFile = z
  .object({
    id: z.string(),
    name: z.string(),
    mimeType: z.string(),
    category: FileCategory,
    size: z.number().int(),
    sha256: z.string(),
    folderId: z.string().nullable(),
    status: z.enum(["uploading", "ready", "missing"]).describe("missing: removed directly in Drive or OneDrive"),
    hidden: z.boolean(),
    linkCount: z.number().int(),
    deletedAt: z.iso.datetime().nullable(),
    lastOpenedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("StoredFile");
export type StoredFile = z.infer<typeof StoredFile>;

export const FileDetails = StoredFile.extend({
  folderPath: z.array(z.object({ id: z.string(), name: z.string() })),
  links: z.array(FileLinkRef),
  provider: StorageProvider,
}).openapi("FileDetails");
export type FileDetails = z.infer<typeof FileDetails>;

export const FolderSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    parentId: z.string().nullable(),
    module: z.string().nullable(),
    fileCount: z.number().int(),
  })
  .openapi("Folder");
export type Folder = z.infer<typeof FolderSchema>;

export const FILE_VIEWS = ["all", "recent", "hidden", "trash"] as const;
export const FileView = z.enum(FILE_VIEWS);
export const FILE_SORTS = ["name", "date", "size", "type"] as const;
export const FileSort = z.enum(FILE_SORTS);

export const FileListQuery = z.object({
  view: FileView.default("all"),
  folderId: z.string().optional().describe("Omit for the top level; ignored by recent, hidden, trash and searches"),
  q: z.string().max(100).optional(),
  category: FileCategory.optional(),
  module: LinkModule.optional().describe("Only files attached to this module"),
  sort: FileSort.default("date"),
  cursor: z.string().optional(),
});

export const FileList = z
  .object({
    files: z.array(StoredFile),
    folders: z.array(FolderSchema).describe("Sub-folders of folderId (empty outside the folder view)"),
    path: z.array(z.object({ id: z.string(), name: z.string() })),
    nextCursor: z.string().nullable(),
  })
  .openapi("FileList");
export type FileList = z.infer<typeof FileList>;

const FileName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((n) => !/[\\/\u0000-\u001f]/.test(n), "must not contain slashes or control characters");

export const UpdateFileRequest = z
  .object({ name: FileName, folderId: z.string().nullable(), hidden: z.boolean() })
  .partial()
  .strict()
  .openapi("UpdateFileRequest");

export const FolderInput = z.object({ name: FileName, parentId: z.string().nullable().optional() }).strict().openapi("FolderInput");
export const UpdateFolderRequest = z
  .object({ name: FileName, parentId: z.string().nullable() })
  .partial()
  .strict()
  .openapi("UpdateFolderRequest");

export const FolderTree = z.object({ folders: z.array(FolderSchema) }).openapi("FolderTree");

export const DuplicateGroups = z
  .object({ groups: z.array(z.object({ sha256: z.string(), size: z.number().int(), files: z.array(StoredFile) })) })
  .openapi("DuplicateGroups");

// --- Uploads ----------------------------------------------------------------

export const AttachTo = z.object({ module: LinkModule, recordId: z.string() }).strict().openapi("AttachTo");
export type AttachTo = z.infer<typeof AttachTo>;

export const StartUploadRequest = z
  .object({
    name: FileName,
    size: z.number().int().positive().max(MAX_FILE_SIZE),
    mimeType: z.string().max(120),
    sha256: z.string().regex(/^[0-9a-f]{64}$/, "lower-case hex SHA-256"),
    folderId: z.string().nullable().optional(),
    attachTo: AttachTo.optional().describe("Link the file to this record once uploaded (or at once, for a duplicate)"),
    allowDuplicate: z.boolean().optional().describe("Upload even if the same content is already in My Files"),
  })
  .strict()
  .openapi("StartUploadRequest");
export type StartUploadRequest = z.infer<typeof StartUploadRequest>;

export const StartUploadResponse = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("duplicate"),
      file: StoredFile.describe("Existing file with the same content; attachTo, if given, now links to it"),
    }),
    z.object({
      kind: z.literal("upload"),
      file: StoredFile,
      upload: z.object({
        url: z.url().describe("PUT the bytes here in chunks with Content-Range; no Authorization header"),
        chunkSize: z.number().int(),
      }),
    }),
  ])
  .openapi("StartUploadResponse");
export type StartUploadResponse = z.infer<typeof StartUploadResponse>;

export const CompleteUploadRequest = z
  .object({ providerFileId: z.string().min(1).max(200).describe("The id in the provider's final chunk response") })
  .strict()
  .openapi("CompleteUploadRequest");

// --- Attachments ------------------------------------------------------------

export const AttachmentList = z.object({ files: z.array(StoredFile) }).openapi("AttachmentList");
export const LinkRequest = z.object({ fileId: z.string(), module: LinkModule, recordId: z.string() }).strict().openapi("LinkRequest");
