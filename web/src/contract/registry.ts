import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { ApiError } from "./common";
import { HealthResponse } from "./health";
import { AccountExport, MeResponse, Settings, UpdateSettingsRequest } from "./me";
import {
  AttachTo,
  AttachmentList,
  CompleteUploadRequest,
  ConnectStorageRequest,
  ConnectStorageResponse,
  DuplicateGroups,
  FileCategory,
  FileDetails,
  FileList,
  FileSort,
  FileView,
  FolderInput,
  FolderSchema,
  FolderTree,
  LinkModule,
  LinkRequest,
  StartUploadRequest,
  StartUploadResponse,
  StorageStatus,
  StoredFile,
  SyncResult,
  UpdateFileRequest,
  UpdateFolderRequest,
} from "./files";
import { CalendarInput, CalendarList, CalendarSchema, Event, EventInput, GoogleCalendarStatus, GoogleSyncResult, OccurrenceList, UpdateGoogleCalendar } from "./calendar";
import { LocalDate } from "./common";
import { HomeResponse } from "./home";
import { Note, NoteInput, NoteList, NoteView } from "./notes";
import { AppNotification, NotificationList, PushConfig, PushSubscriptionInput, SnoozeRequest } from "./notifications";
import { RegionsResponse } from "./regions";
import { SearchResponse } from "./search";
import { SyncState } from "./sync";
import { BulkTaskRequest, Task, TaskInput, TaskList, TaskView } from "./todo";
import {
  BulkCreateVaultItems,
  ChangeMasterRequest,
  ChangeViewRequest,
  CreateIdDocument,
  CreateVaultItem,
  DeviceUnlockRequest,
  DeviceUnlockResponse,
  IdDocument,
  IdDocumentList,
  MasterAuth,
  RecordEventRequest,
  RecoverRequest,
  RecoveryWraps,
  RegisterVaultDevice,
  RenewIdDocument,
  ReplaceRecoveryRequest,
  ResetVaultRequest,
  RevealAllRequest,
  RevealAllSecrets,
  RevealResponse,
  SecurityAlertRequest,
  UnlockResponse,
  UpdateIdDocument,
  UpdateVaultItem,
  VaultCollection,
  VaultCollectionInput,
  VaultCollectionList,
  VaultDevice,
  VaultDeviceList,
  VaultEventList,
  VaultItem,
  VaultItemList,
  VaultSettings,
  VaultSetupRequest,
  VaultStatus,
  ViewAuth,
  ViewKeyResponse,
} from "./vault";
import * as F from "./fitness";
import * as M from "./membership";
import * as J from "./journey";
import * as C from "./cashflow";
import * as T from "./travel";
import * as W from "./wealth";
import { z } from "./zod";

/**
 * Every API route is registered here. `pnpm contract` turns this registry into
 * contract/openapi.json, which the Flutter client is generated from.
 */
export const registry = new OpenAPIRegistry();

registry.register("ApiError", ApiError);

registry.registerPath({
  method: "get",
  path: "/api/v1/health",
  operationId: "getHealth",
  summary: "Service and database health",
  tags: ["system"],
  responses: {
    200: {
      description: "Service is running",
      content: { "application/json": { schema: HealthResponse } },
    },
  },
});

// Account endpoints accept either the session cookie (web) or
// `Authorization: Bearer <token>` (Flutter; token from sign-in's
// `set-auth-token` response header).
const bearer = registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
});
const authed = [{ [bearer.name]: [] }];
const errors = {
  400: { description: "Invalid request", content: { "application/json": { schema: ApiError } } },
  401: { description: "Not signed in", content: { "application/json": { schema: ApiError } } },
};

registry.registerPath({
  method: "get",
  path: "/api/v1/regions",
  operationId: "listRegions",
  summary: "Supported countries and their default formats",
  tags: ["settings"],
  responses: { 200: { description: "Regions", content: { "application/json": { schema: RegionsResponse } } } },
});

registry.registerPath({
  method: "get",
  path: "/api/v1/me",
  operationId: "getMe",
  summary: "Signed-in user and their settings",
  tags: ["settings"],
  security: authed,
  responses: {
    200: { description: "Current user", content: { "application/json": { schema: MeResponse } } },
    401: errors[401],
  },
});

registry.registerPath({
  method: "patch",
  path: "/api/v1/me/settings",
  operationId: "updateSettings",
  summary: "Change settings, or finish onboarding",
  tags: ["settings"],
  security: authed,
  request: { body: { content: { "application/json": { schema: UpdateSettingsRequest } } } },
  responses: {
    200: { description: "Updated settings", content: { "application/json": { schema: Settings } } },
    ...errors,
  },
});

registry.registerPath({
  method: "get",
  path: "/api/v1/me/export",
  operationId: "exportAccount",
  summary: "Download everything Sarvix holds about the account",
  tags: ["settings"],
  security: authed,
  responses: {
    200: { description: "Account export", content: { "application/json": { schema: AccountExport } } },
    401: errors[401],
  },
});

// ---------------------------------------------------------------------------
// Phase 2: Notes, To-Do, Calendar, notifications, Home and search.
// DELETE on a note, task or event moves it to Recently Deleted (purged after
// 30 days); DELETE on an item already there removes it for good.
// ---------------------------------------------------------------------------

const ok = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { "application/json": { schema } } });
const body = <T extends z.ZodType>(schema: T) => ({ body: { content: { "application/json": { schema } } } });
const idParam = z.object({ id: z.string() });
const notFound = { description: "Not found", content: { "application/json": { schema: ApiError } } };
const noContent = { 204: { description: "Done" } };

type Op = {
  method: "get" | "post" | "patch" | "put" | "delete";
  path: string;
  operationId: string;
  summary: string;
  tag: string;
  request?: Record<string, unknown>;
  responses: Record<number, unknown>;
};

const op = ({ tag, request, responses, ...rest }: Op) =>
  registry.registerPath({
    ...rest,
    tags: [tag],
    security: authed,
    ...(request ? { request } : {}),
    responses: { ...responses, ...errors, ...(rest.path.includes("{id}") ? { 404: notFound } : {}) },
  } as Parameters<typeof registry.registerPath>[0]);

// Notes
op({ method: "get", path: "/api/v1/notes", operationId: "listNotes", summary: "List notes", tag: "notes",
  request: { query: z.object({ view: NoteView.optional(), q: z.string().optional(), tag: z.string().optional() }) },
  responses: { 200: ok("Notes and every tag in use", NoteList) } });
op({ method: "post", path: "/api/v1/notes", operationId: "createNote", summary: "Create a note", tag: "notes", request: body(NoteInput), responses: { 201: ok("Created", Note) } });
op({ method: "get", path: "/api/v1/notes/{id}", operationId: "getNote", summary: "Get a note", tag: "notes", request: { params: idParam }, responses: { 200: ok("Note", Note) } });
op({ method: "patch", path: "/api/v1/notes/{id}", operationId: "updateNote", summary: "Change a note", tag: "notes", request: { params: idParam, ...body(NoteInput) }, responses: { 200: ok("Note", Note) } });
op({ method: "delete", path: "/api/v1/notes/{id}", operationId: "deleteNote", summary: "Delete a note", tag: "notes", request: { params: idParam }, responses: noContent });
op({ method: "post", path: "/api/v1/notes/{id}/restore", operationId: "restoreNote", summary: "Restore from Recently Deleted", tag: "notes", request: { params: idParam }, responses: { 200: ok("Note", Note) } });
op({ method: "post", path: "/api/v1/notes/{id}/duplicate", operationId: "duplicateNote", summary: "Copy a note", tag: "notes", request: { params: idParam }, responses: { 201: ok("Copy", Note) } });
op({ method: "get", path: "/api/v1/notes/{id}/markdown", operationId: "exportNoteMarkdown", summary: "Download a note as Markdown", tag: "notes", request: { params: idParam },
  responses: { 200: { description: "Markdown file", content: { "text/markdown": { schema: z.string() } } } } });

// To-Do
op({ method: "get", path: "/api/v1/tasks", operationId: "listTasks", summary: "List top-level tasks in a view, with counts for every view", tag: "todo",
  request: { query: z.object({ view: TaskView.optional(), q: z.string().optional(), tag: z.string().optional() }) },
  responses: { 200: ok("Tasks", TaskList) } });
op({ method: "post", path: "/api/v1/tasks", operationId: "createTask", summary: "Create a task or subtask", tag: "todo", request: body(TaskInput), responses: { 201: ok("Created", Task) } });
op({ method: "get", path: "/api/v1/tasks/{id}", operationId: "getTask", summary: "Get a task", tag: "todo", request: { params: idParam }, responses: { 200: ok("Task", Task) } });
op({ method: "patch", path: "/api/v1/tasks/{id}", operationId: "updateTask", summary: "Change a task; completing a repeating task creates the next one", tag: "todo",
  request: { params: idParam, ...body(TaskInput) }, responses: { 200: ok("Task", Task) } });
op({ method: "delete", path: "/api/v1/tasks/{id}", operationId: "deleteTask", summary: "Delete a task", tag: "todo", request: { params: idParam }, responses: noContent });
op({ method: "post", path: "/api/v1/tasks/{id}/restore", operationId: "restoreTask", summary: "Restore from Recently Deleted", tag: "todo", request: { params: idParam }, responses: { 200: ok("Task", Task) } });
op({ method: "post", path: "/api/v1/tasks/{id}/duplicate", operationId: "duplicateTask", summary: "Copy a task and its subtasks", tag: "todo", request: { params: idParam }, responses: { 201: ok("Copy", Task) } });
op({ method: "post", path: "/api/v1/tasks/bulk", operationId: "bulkUpdateTasks", summary: "Apply one action to several tasks", tag: "todo", request: body(BulkTaskRequest),
  responses: { 200: ok("Count", z.object({ updated: z.int() })) } });

// Calendar
op({ method: "get", path: "/api/v1/calendars", operationId: "listCalendars", summary: "List calendars", tag: "calendar", responses: { 200: ok("Calendars", CalendarList) } });
op({ method: "post", path: "/api/v1/calendars", operationId: "createCalendar", summary: "Create a calendar", tag: "calendar", request: body(CalendarInput), responses: { 201: ok("Created", CalendarSchema) } });
op({ method: "patch", path: "/api/v1/calendars/{id}", operationId: "updateCalendar", summary: "Rename, recolour, show or hide a calendar", tag: "calendar",
  request: { params: idParam, ...body(CalendarInput) }, responses: { 200: ok("Calendar", CalendarSchema) } });
op({ method: "delete", path: "/api/v1/calendars/{id}", operationId: "deleteCalendar", summary: "Delete a calendar and its events", tag: "calendar", request: { params: idParam }, responses: noContent });
// Google Calendar two-way sync (docs/adr/0018).
op({ method: "get", path: "/api/v1/calendars/google", operationId: "getGoogleCalendar", summary: "Google Calendar connection and its calendars", tag: "calendar", responses: { 200: ok("Status", GoogleCalendarStatus) } });
op({ method: "post", path: "/api/v1/calendars/google/connect", operationId: "connectGoogleCalendar", summary: "Start connecting Google Calendar; returns where to send the person", tag: "calendar",
  responses: { 200: ok("Sign-in URL", z.object({ url: z.string() })) } });
op({ method: "patch", path: "/api/v1/calendars/google", operationId: "updateGoogleCalendar", summary: "Choose calendars to import and what is copied to Google", tag: "calendar",
  request: body(UpdateGoogleCalendar), responses: { 200: ok("Status", GoogleCalendarStatus) } });
op({ method: "post", path: "/api/v1/calendars/google/sync", operationId: "syncGoogleCalendar", summary: "Sync with Google Calendar now", tag: "calendar", responses: { 200: ok("Result", GoogleSyncResult) } });
op({ method: "delete", path: "/api/v1/calendars/google", operationId: "disconnectGoogleCalendar", summary: "Disconnect Google Calendar; removeCopies also deletes the Sarvix calendar in Google", tag: "calendar",
  request: { query: z.object({ removeCopies: z.enum(["1"]).optional() }) }, responses: noContent });
op({ method: "get", path: "/api/v1/events", operationId: "listOccurrences", summary: "Event occurrences overlapping [from, to)", tag: "calendar",
  request: { query: z.object({ from: LocalDate, to: LocalDate, calendarId: z.array(z.string()).optional(), q: z.string().optional() }) },
  responses: { 200: ok("Occurrences", OccurrenceList) } });
op({ method: "post", path: "/api/v1/events", operationId: "createEvent", summary: "Create an event", tag: "calendar", request: body(EventInput), responses: { 201: ok("Created", Event) } });
op({ method: "get", path: "/api/v1/events/deleted", operationId: "listDeletedEvents", summary: "Events in Recently Deleted", tag: "calendar",
  responses: { 200: ok("Events", z.object({ events: z.array(Event) })) } });
op({ method: "get", path: "/api/v1/events/{id}", operationId: "getEvent", summary: "Get an event", tag: "calendar", request: { params: idParam }, responses: { 200: ok("Event", Event) } });
op({ method: "put", path: "/api/v1/events/{id}", operationId: "replaceEvent", summary: "Replace an event (all occurrences)", tag: "calendar",
  request: { params: idParam, ...body(EventInput) }, responses: { 200: ok("Event", Event) } });
op({ method: "delete", path: "/api/v1/events/{id}", operationId: "deleteEvent", summary: "Delete an event", tag: "calendar", request: { params: idParam }, responses: noContent });
op({ method: "post", path: "/api/v1/events/{id}/restore", operationId: "restoreEvent", summary: "Restore from Recently Deleted", tag: "calendar", request: { params: idParam }, responses: { 200: ok("Event", Event) } });
op({ method: "post", path: "/api/v1/events/{id}/duplicate", operationId: "duplicateEvent", summary: "Copy an event", tag: "calendar", request: { params: idParam }, responses: { 201: ok("Copy", Event) } });

// Notifications and push
op({ method: "get", path: "/api/v1/notifications", operationId: "listNotifications", summary: "Notification center, newest first", tag: "notifications",
  request: { query: z.object({ unread: z.enum(["true", "false"]).optional(), limit: z.int().optional() }) },
  responses: { 200: ok("Notifications", NotificationList) } });
op({ method: "post", path: "/api/v1/notifications/read-all", operationId: "markAllNotificationsRead", summary: "Mark everything read", tag: "notifications",
  responses: { 200: ok("Count", z.object({ updated: z.int() })) } });
op({ method: "patch", path: "/api/v1/notifications/{id}", operationId: "setNotificationRead", summary: "Mark read or unread", tag: "notifications",
  request: { params: idParam, ...body(z.object({ read: z.boolean() })) }, responses: { 200: ok("Notification", AppNotification) } });
op({ method: "delete", path: "/api/v1/notifications/{id}", operationId: "deleteNotification", summary: "Dismiss a notification", tag: "notifications", request: { params: idParam }, responses: noContent });
op({ method: "post", path: "/api/v1/notifications/{id}/snooze", operationId: "snoozeNotification", summary: "Remind again later", tag: "notifications",
  request: { params: idParam, ...body(SnoozeRequest) }, responses: { 200: ok("Snoozed", z.object({ snoozedUntil: z.iso.datetime() })) } });
op({ method: "get", path: "/api/v1/push/config", operationId: "getPushConfig", summary: "Which push channels the server can send", tag: "notifications", responses: { 200: ok("Config", PushConfig) } });
op({ method: "post", path: "/api/v1/push/subscriptions", operationId: "addPushSubscription", summary: "Register this device for push", tag: "notifications", request: body(PushSubscriptionInput), responses: noContent });
op({ method: "delete", path: "/api/v1/push/subscriptions", operationId: "removePushSubscription", summary: "Stop push to this device", tag: "notifications",
  request: body(z.object({ endpoint: z.string() })), responses: noContent });

// Home and search
op({ method: "get", path: "/api/v1/home", operationId: "getHome", summary: "Home dashboard for today", tag: "home", responses: { 200: ok("Dashboard", HomeResponse) } });
op({ method: "get", path: "/api/v1/search", operationId: "search", summary: "Search notes, tasks and events", tag: "search",
  request: { query: z.object({ q: z.string() }) }, responses: { 200: ok("Results", SearchResponse) } });

// Offline sync (docs/adr/0006). Writes accept an Idempotency-Key header (a replay
// returns the first response) and If-Match with the record's updatedAt (a stale
// base gets 409 conflict). Creates accept an optional client-generated id.
op({ method: "get", path: "/api/v1/sync", operationId: "getSyncState", summary: "Change counters per module", tag: "sync", responses: { 200: ok("Counters", SyncState) } });

// ---------------------------------------------------------------------------
// Phase 3: storage connection and My Files (docs/adr/0013). Uploads go
// straight to Google Drive or OneDrive: start an upload here, PUT the bytes
// in chunks to the returned URL, then call complete with the provider's id.
// ---------------------------------------------------------------------------

op({ method: "get", path: "/api/v1/storage", operationId: "getStorage", summary: "Connected storage and available providers", tag: "storage", responses: { 200: ok("Storage", StorageStatus) } });
op({ method: "post", path: "/api/v1/storage/connect", operationId: "connectStorage", summary: "Start connecting (or reconnecting) Google Drive or OneDrive", tag: "storage",
  request: body(ConnectStorageRequest), responses: { 200: ok("Where to send the person", ConnectStorageResponse) } });
op({ method: "post", path: "/api/v1/storage/sync", operationId: "syncStorage", summary: "Check which files still exist in the provider", tag: "storage", responses: { 200: ok("Result", SyncResult) } });

op({ method: "get", path: "/api/v1/files", operationId: "listFiles", summary: "List files and folders", tag: "files",
  request: { query: z.object({ view: FileView.optional(), folderId: z.string().optional(), q: z.string().optional(), category: FileCategory.optional(), module: LinkModule.optional(), sort: FileSort.optional(), cursor: z.string().optional() }) },
  responses: { 200: ok("Files", FileList) } });
op({ method: "get", path: "/api/v1/files/{id}", operationId: "getFile", summary: "File details and the records it is attached to", tag: "files", request: { params: idParam }, responses: { 200: ok("File", FileDetails) } });
op({ method: "patch", path: "/api/v1/files/{id}", operationId: "updateFile", summary: "Rename, move or hide a file", tag: "files", request: { params: idParam, ...body(UpdateFileRequest) }, responses: { 200: ok("File", StoredFile) } });
op({ method: "delete", path: "/api/v1/files/{id}", operationId: "trashFile", summary: "Move a file to Trash (force=1 when it is attached to records)", tag: "files",
  request: { params: idParam, query: z.object({ force: z.enum(["1"]).optional() }) }, responses: noContent });
op({ method: "post", path: "/api/v1/files/{id}/restore", operationId: "restoreFile", summary: "Restore a file from Trash", tag: "files", request: { params: idParam }, responses: { 200: ok("File", StoredFile) } });
op({ method: "delete", path: "/api/v1/files/{id}/permanent", operationId: "deleteFileForever", summary: "Delete a file in Trash for good (it goes to the provider's own trash)", tag: "files", request: { params: idParam }, responses: noContent });
op({ method: "post", path: "/api/v1/files/{id}/copy", operationId: "copyFile", summary: "Make a separate copy", tag: "files", request: { params: idParam }, responses: { 201: ok("Copy", StoredFile) } });
op({ method: "get", path: "/api/v1/files/{id}/content", operationId: "getFileContent", summary: "File content (supports Range; download=1 for a download)", tag: "files",
  request: { params: idParam, query: z.object({ download: z.enum(["1"]).optional(), thumb: z.enum(["1"]).optional() }) },
  responses: { 200: { description: "The file's bytes" }, 206: { description: "Part of the file" } } });
op({ method: "post", path: "/api/v1/files/uploads", operationId: "startUpload", summary: "Start an upload, or reuse a file with the same content", tag: "files",
  request: body(StartUploadRequest), responses: { 200: ok("Duplicate found", StartUploadResponse), 201: ok("Upload started", StartUploadResponse) } });
op({ method: "post", path: "/api/v1/files/{id}/complete", operationId: "completeUpload", summary: "Check a finished upload and add it to My Files", tag: "files",
  request: { params: idParam, ...body(CompleteUploadRequest) }, responses: { 200: ok("File", StoredFile) } });
op({ method: "post", path: "/api/v1/files/{id}/cancel", operationId: "cancelUpload", summary: "Abandon an upload", tag: "files", request: { params: idParam }, responses: noContent });
op({ method: "get", path: "/api/v1/files/duplicates", operationId: "listDuplicates", summary: "Files with identical content", tag: "files", responses: { 200: ok("Groups", DuplicateGroups) } });

op({ method: "get", path: "/api/v1/files/folders", operationId: "listFolders", summary: "Every folder", tag: "files", responses: { 200: ok("Folders", FolderTree) } });
op({ method: "post", path: "/api/v1/files/folders", operationId: "createFolder", summary: "Create a folder", tag: "files", request: body(FolderInput), responses: { 201: ok("Folder", FolderSchema) } });
op({ method: "patch", path: "/api/v1/files/folders/{id}", operationId: "updateFolder", summary: "Rename or move a folder", tag: "files", request: { params: idParam, ...body(UpdateFolderRequest) }, responses: { 200: ok("Folder", FolderSchema) } });
op({ method: "delete", path: "/api/v1/files/folders/{id}", operationId: "deleteFolder", summary: "Delete an empty folder", tag: "files", request: { params: idParam }, responses: noContent });

op({ method: "get", path: "/api/v1/files/attachments", operationId: "listAttachments", summary: "Files attached to a record", tag: "files", request: { query: AttachTo }, responses: { 200: ok("Files", AttachmentList) } });
op({ method: "post", path: "/api/v1/files/attachments", operationId: "attachFile", summary: "Attach an existing file to a record", tag: "files", request: body(LinkRequest), responses: noContent });
op({ method: "delete", path: "/api/v1/files/attachments", operationId: "detachFile", summary: "Detach a file from a record", tag: "files", request: body(LinkRequest), responses: noContent });

// --- Vault and My IDs (docs/adr/0014) ------------------------------------------

op({ method: "get", path: "/api/v1/vault", operationId: "getVault", summary: "Vault status, key-derivation settings and salts (no secrets)", tag: "vault", responses: { 200: ok("Status", VaultStatus) } });
op({ method: "post", path: "/api/v1/vault", operationId: "createVault", summary: "Set up the Vault with keys made on the device", tag: "vault", request: body(VaultSetupRequest), responses: { 201: ok("Status", VaultStatus) } });
op({ method: "delete", path: "/api/v1/vault", operationId: "resetVault", summary: "Delete the Vault and every Vault and My IDs record (no recovery)", tag: "vault", request: body(ResetVaultRequest), responses: noContent });
op({ method: "post", path: "/api/v1/vault/confirm-recovery", operationId: "confirmVaultRecovery", summary: "The person saved their recovery key", tag: "vault", responses: noContent });
op({ method: "post", path: "/api/v1/vault/unlock", operationId: "unlockVault", summary: "Check the master password; returns the wrapped browse key", tag: "vault", request: body(MasterAuth), responses: { 200: ok("Wrapped key", UnlockResponse) } });
op({ method: "post", path: "/api/v1/vault/verify-view", operationId: "verifyVaultView", summary: "Check the view password; returns the wrapped secret key", tag: "vault", request: body(ViewAuth), responses: { 200: ok("Wrapped key", ViewKeyResponse) } });
op({ method: "post", path: "/api/v1/vault/master-password", operationId: "changeVaultMaster", summary: "Change the master password (revokes quick unlock everywhere)", tag: "vault", request: body(ChangeMasterRequest), responses: noContent });
op({ method: "post", path: "/api/v1/vault/view-password", operationId: "changeVaultView", summary: "Change the view password", tag: "vault", request: body(ChangeViewRequest), responses: noContent });
op({ method: "get", path: "/api/v1/vault/recovery", operationId: "getVaultRecoveryWraps", summary: "Data keys wrapped by the recovery key", tag: "vault", responses: { 200: ok("Wrapped keys", RecoveryWraps) } });
op({ method: "post", path: "/api/v1/vault/recovery", operationId: "recoverVault", summary: "Set new passwords with the recovery key", tag: "vault", request: body(RecoverRequest), responses: noContent });
op({ method: "post", path: "/api/v1/vault/recovery-key", operationId: "replaceVaultRecoveryKey", summary: "Issue a new recovery key; the old one stops working", tag: "vault", request: body(ReplaceRecoveryRequest), responses: noContent });
op({ method: "patch", path: "/api/v1/vault/settings", operationId: "updateVaultSettings", summary: "Auto-lock, clipboard, history and reminder settings", tag: "vault", request: body(VaultSettings.partial()), responses: { 200: ok("Settings", VaultSettings) } });

op({ method: "get", path: "/api/v1/vault/items", operationId: "listVaultItems", summary: "Every item, without secrets", tag: "vault", responses: { 200: ok("Items", VaultItemList) } });
op({ method: "post", path: "/api/v1/vault/items", operationId: "createVaultItem", summary: "Add an item encrypted on the device", tag: "vault", request: body(CreateVaultItem), responses: { 201: ok("Item", VaultItem) } });
op({ method: "post", path: "/api/v1/vault/items/bulk", operationId: "createVaultItems", summary: "Import or restore many items", tag: "vault", request: body(BulkCreateVaultItems), responses: { 201: ok("Items", VaultItemList) } });
op({ method: "patch", path: "/api/v1/vault/items/{id}", operationId: "updateVaultItem", summary: "Change an item (409 if it changed elsewhere)", tag: "vault", request: { params: idParam, ...body(UpdateVaultItem) }, responses: { 200: ok("Item", VaultItem) } });
op({ method: "delete", path: "/api/v1/vault/items/{id}", operationId: "deleteVaultItem", summary: "Move to Trash, or delete for good (force=1 or already in Trash)", tag: "vault",
  request: { params: idParam, query: z.object({ force: z.enum(["1"]).optional() }) }, responses: noContent });
op({ method: "post", path: "/api/v1/vault/items/{id}/restore", operationId: "restoreVaultItem", summary: "Restore from Trash", tag: "vault", request: { params: idParam }, responses: { 200: ok("Item", VaultItem) } });
op({ method: "post", path: "/api/v1/vault/items/{id}/reveal", operationId: "revealVaultItem", summary: "The item's secret blob, with the view password (logged)", tag: "vault", request: { params: idParam, ...body(ViewAuth) }, responses: { 200: ok("Secret", RevealResponse) } });
op({ method: "post", path: "/api/v1/vault/items/{id}/reviewed", operationId: "markVaultItemReviewed", summary: "Review done; the next date moves on by the item's interval", tag: "vault",
  request: { params: idParam, ...body(z.object({ today: LocalDate })) }, responses: { 200: ok("Item", VaultItem) } });
op({ method: "post", path: "/api/v1/vault/reveal-all", operationId: "revealAllVaultSecrets", summary: "Every secret blob, for the security check, backups and exports (logged)", tag: "vault", request: body(RevealAllRequest), responses: { 200: ok("Secrets", RevealAllSecrets) } });

op({ method: "get", path: "/api/v1/vault/collections", operationId: "listVaultCollections", summary: "Collections", tag: "vault", responses: { 200: ok("Collections", VaultCollectionList) } });
op({ method: "post", path: "/api/v1/vault/collections", operationId: "createVaultCollection", summary: "Add a collection", tag: "vault", request: body(VaultCollectionInput), responses: { 201: ok("Collection", VaultCollection) } });
op({ method: "patch", path: "/api/v1/vault/collections/{id}", operationId: "renameVaultCollection", summary: "Rename a collection", tag: "vault", request: { params: idParam, ...body(VaultCollectionInput.pick({ nameBlob: true })) }, responses: { 200: ok("Collection", VaultCollection) } });
op({ method: "delete", path: "/api/v1/vault/collections/{id}", operationId: "deleteVaultCollection", summary: "Delete a collection (its items stay)", tag: "vault", request: { params: idParam }, responses: noContent });

op({ method: "get", path: "/api/v1/vault/devices", operationId: "listVaultDevices", summary: "Devices and passkeys that can quick-unlock", tag: "vault", responses: { 200: ok("Devices", VaultDeviceList) } });
op({ method: "post", path: "/api/v1/vault/devices", operationId: "registerVaultDevice", summary: "Add quick unlock on this device (needs the master password)", tag: "vault", request: body(RegisterVaultDevice), responses: { 201: ok("Device", VaultDevice) } });
op({ method: "delete", path: "/api/v1/vault/devices", operationId: "revokeAllVaultDevices", summary: "Turn off quick unlock everywhere", tag: "vault", responses: noContent });
op({ method: "delete", path: "/api/v1/vault/devices/{id}", operationId: "revokeVaultDevice", summary: "Turn off quick unlock on one device", tag: "vault", request: { params: idParam }, responses: noContent });
op({ method: "post", path: "/api/v1/vault/devices/{id}/unlock", operationId: "unlockVaultWithDevice", summary: "Release the device's wrapped key (5 wrong tries revoke it)", tag: "vault",
  request: { params: idParam, ...body(DeviceUnlockRequest) }, responses: { 200: ok("Wrapped key", DeviceUnlockResponse) } });

op({ method: "get", path: "/api/v1/vault/events", operationId: "listVaultEvents", summary: "Recent security activity", tag: "vault", responses: { 200: ok("Events", VaultEventList) } });
op({ method: "post", path: "/api/v1/vault/events", operationId: "recordVaultEvent", summary: "Record a copy, backup, import or export done on the device", tag: "vault", request: body(RecordEventRequest), responses: noContent });
op({ method: "post", path: "/api/v1/vault/security-alert", operationId: "vaultSecurityAlert", summary: "Counts from the on-device security check (raises one notification a day)", tag: "vault", request: body(SecurityAlertRequest), responses: noContent });

op({ method: "get", path: "/api/v1/ids", operationId: "listIdDocuments", summary: "Every ID document, without protected details", tag: "ids", responses: { 200: ok("Documents", IdDocumentList) } });
op({ method: "post", path: "/api/v1/ids", operationId: "createIdDocument", summary: "Add a document encrypted on the device", tag: "ids", request: body(CreateIdDocument), responses: { 201: ok("Document", IdDocument) } });
op({ method: "patch", path: "/api/v1/ids/{id}", operationId: "updateIdDocument", summary: "Change a document (409 if it changed elsewhere)", tag: "ids", request: { params: idParam, ...body(UpdateIdDocument) }, responses: { 200: ok("Document", IdDocument) } });
op({ method: "delete", path: "/api/v1/ids/{id}", operationId: "deleteIdDocument", summary: "Move to Trash, or delete for good (force=1 or already in Trash)", tag: "ids",
  request: { params: idParam, query: z.object({ force: z.enum(["1"]).optional() }) }, responses: noContent });
op({ method: "post", path: "/api/v1/ids/{id}/restore", operationId: "restoreIdDocument", summary: "Restore from Trash", tag: "ids", request: { params: idParam }, responses: { 200: ok("Document", IdDocument) } });
op({ method: "post", path: "/api/v1/ids/{id}/reveal", operationId: "revealIdDocument", summary: "The document's protected details, with the view password (logged)", tag: "ids", request: { params: idParam, ...body(ViewAuth) }, responses: { 200: ok("Secret", RevealResponse) } });
op({ method: "post", path: "/api/v1/ids/{id}/renew", operationId: "renewIdDocument", summary: "Add the renewed document; the old one is kept as history", tag: "ids", request: { params: idParam, ...body(RenewIdDocument) }, responses: { 201: ok("New document", IdDocument) } });

// --- Phase 6: Fitness, Travel and My Journey (docs/adr/0015, 0016) ------------------

const range = z.object({ from: LocalDate.optional(), to: LocalDate.optional(), q: z.string().optional(), limit: z.string().optional() });
const pascal = (s: string) => s.replace(/(^|-)(\w)/g, (_m, _d, c: string) => c.toUpperCase());

/** List, add, read, change (partial body) and delete for one record collection. */
function collection(module: string, path: string, name: string, input: z.ZodObject, output: z.ZodObject, dated = false) {
  const base = `/api/v1/${module}/${path}`;
  const id = pascal(path);
  const list = z.object({ items: z.array(output) }).openapi(`${pascal(module)}${id}List`);
  op({ method: "get", path: base, operationId: `list${pascal(module)}${id}`, summary: `${name}s${dated ? " (?from=&to= by date)" : ""}`, tag: module, request: { query: range }, responses: { 200: ok(`${name}s`, list) } });
  op({ method: "post", path: base, operationId: `create${pascal(module)}${id}`, summary: `Add a ${name.toLowerCase()}`, tag: module, request: body(input), responses: { 201: ok(name, output) } });
  op({ method: "get", path: `${base}/{id}`, operationId: `get${pascal(module)}${id}`, summary: `One ${name.toLowerCase()}`, tag: module, request: { params: idParam }, responses: { 200: ok(name, output) } });
  op({ method: "patch", path: `${base}/{id}`, operationId: `update${pascal(module)}${id}`, summary: `Change a ${name.toLowerCase()}; fields not sent stay as they are`, tag: module, request: { params: idParam, ...body(input.partial()) }, responses: { 200: ok(name, output) } });
  op({ method: "delete", path: `${base}/{id}`, operationId: `delete${pascal(module)}${id}`, summary: `Delete a ${name.toLowerCase()}`, tag: module, request: { params: idParam }, responses: noContent });
}

collection("fitness", "exercises", "Custom exercise", F.ExerciseInput, F.Exercise);
collection("fitness", "routines", "Routine", F.RoutineInput, F.Routine);
collection("fitness", "workouts", "Workout", F.WorkoutInput, F.Workout, true);
collection("fitness", "foods", "Food", F.FoodInput, F.Food);
collection("fitness", "food-entries", "Food entry", F.FoodEntryInput, F.FoodEntry, true);
collection("fitness", "meals", "Saved meal", F.SavedMealInput, F.SavedMeal);
collection("fitness", "water", "Water entry", F.WaterInput, F.Water, true);
collection("fitness", "diet-periods", "Diet period", F.DietPeriodInput, F.DietPeriod, true);
collection("fitness", "activity", "Activity day", F.ActivityInput, F.Activity, true);
collection("fitness", "body", "Body entry", F.BodyEntryInput, F.BodyEntry, true);
collection("fitness", "reports", "Health report", F.HealthReportInput, F.HealthReport, true);

op({ method: "get", path: "/api/v1/fitness/profile", operationId: "getFitnessProfile", summary: "Goals, targets, units and Fitness preferences", tag: "fitness", responses: { 200: ok("Profile", F.FitnessProfile) } });
op({ method: "patch", path: "/api/v1/fitness/profile", operationId: "updateFitnessProfile", summary: "Change Fitness preferences", tag: "fitness", request: body(F.FitnessProfile.partial()), responses: { 200: ok("Profile", F.FitnessProfile) } });
op({ method: "get", path: "/api/v1/fitness/plan", operationId: "getWeeklyPlan", summary: "The repeating weekly workout plan", tag: "fitness", responses: { 200: ok("Plan", F.WeeklyPlan) } });
op({ method: "put", path: "/api/v1/fitness/plan", operationId: "setWeeklyPlan", summary: "Replace the weekly plan; planned sessions not yet started follow it", tag: "fitness", request: body(F.WeeklyPlan), responses: { 200: ok("Plan", F.WeeklyPlan) } });
op({ method: "get", path: "/api/v1/fitness/overview", operationId: "getFitnessOverview", summary: "Today and the last seven days (creates planned sessions from the plan)", tag: "fitness", request: { query: z.object({ date: LocalDate.optional() }) }, responses: { 200: ok("Overview", F.FitnessOverview) } });
op({ method: "get", path: "/api/v1/fitness/insights", operationId: "getFitnessInsights", summary: "Summaries, trends and records for a date range (up to 400 days)", tag: "fitness", request: { query: F.Range }, responses: { 200: ok("Insights", F.Insights) } });
op({ method: "get", path: "/api/v1/fitness/library", operationId: "listExerciseLibrary", summary: "Built-in exercises plus your own", tag: "fitness", responses: { 200: ok("Exercises", z.object({ exercises: z.array(F.Exercise) }).openapi("ExerciseLibrary")) } });
op({ method: "get", path: "/api/v1/fitness/foods/search", operationId: "searchFoods", summary: "Your foods, then Open Food Facts and USDA results", tag: "fitness", request: { query: z.object({ q: z.string() }) }, responses: { 200: ok("Foods", F.FoodSearch) } });
op({ method: "get", path: "/api/v1/fitness/foods/barcode/{code}", operationId: "foodByBarcode", summary: "Look up a packaged food by its barcode", tag: "fitness", request: { params: z.object({ code: z.string() }) }, responses: { 200: ok("Food", F.Food), 404: notFound } });
op({ method: "get", path: "/api/v1/fitness/foods/mine", operationId: "myFoods", summary: "My Foods, favourites and recent foods", tag: "fitness", responses: { 200: ok("Foods", z.object({ mine: z.array(F.Food), favorites: z.array(F.Food), recent: z.array(F.Food) }).openapi("MyFoods")) } });
op({ method: "put", path: "/api/v1/fitness/foods/{id}/favorite", operationId: "favoriteFood", summary: "Add to favourites", tag: "fitness", request: { params: idParam }, responses: { 200: ok("Favourite", z.object({ favorite: z.boolean() })) } });
op({ method: "delete", path: "/api/v1/fitness/foods/{id}/favorite", operationId: "unfavoriteFood", summary: "Remove from favourites", tag: "fitness", request: { params: idParam }, responses: { 200: ok("Favourite", z.object({ favorite: z.boolean() })) } });
op({ method: "post", path: "/api/v1/fitness/food-entries/copy", operationId: "copyFoodEntries", summary: "Copy a meal or a whole day to another date", tag: "fitness", request: body(F.CopyEntriesRequest), responses: { 201: ok("Entries", z.object({ entries: z.array(F.FoodEntry) })) } });
op({ method: "post", path: "/api/v1/fitness/meals/{id}/log", operationId: "logSavedMeal", summary: "Log a saved meal on a date", tag: "fitness", request: { params: idParam, ...body(F.LogMealRequest) }, responses: { 201: ok("Entries", z.object({ entries: z.array(F.FoodEntry) })) } });
op({ method: "post", path: "/api/v1/fitness/health/sync", operationId: "syncHealthData", summary: "Read-only import from Apple Health or Health Connect", tag: "fitness", request: body(F.HealthSyncRequest), responses: { 200: ok("Imported", z.object({ days: z.int(), workouts: z.int(), body: z.int() })) } });
op({ method: "get", path: "/api/v1/fitness/health/connections", operationId: "listHealthConnections", summary: "Devices that sync health data", tag: "fitness", responses: { 200: ok("Connections", F.HealthConnectionList) } });
op({ method: "delete", path: "/api/v1/fitness/health/connections/{deviceId}", operationId: "disconnectHealth", summary: "Stop syncing (?purge=1 also deletes what it sent)", tag: "fitness",
  request: { params: z.object({ deviceId: z.string() }), query: z.object({ purge: z.enum(["1"]).optional() }) }, responses: noContent });
op({ method: "get", path: "/api/v1/fitness/export", operationId: "exportFitness", summary: "JSON of the chosen types (?types=), or CSV of one collection (?csv=)", tag: "fitness",
  request: { query: z.object({ types: z.string().optional(), csv: z.string().optional() }) }, responses: { 200: { description: "Download" } } });
op({ method: "delete", path: "/api/v1/fitness/data", operationId: "deleteFitnessData", summary: "Delete every record of the chosen types (?types=body,reports)", tag: "fitness", request: { query: z.object({ types: z.string() }) }, responses: noContent });

collection("travel", "places", "Place", T.PlaceInput, T.Place);
collection("travel", "trips", "Trip", T.TripInput, T.Trip, true);
collection("travel", "expenses", "Expense", T.ExpenseInput, T.Expense, true);
op({ method: "get", path: "/api/v1/travel/overview", operationId: "getTravelOverview", summary: "Places, trips by phase, counts and preferences", tag: "travel", responses: { 200: ok("Overview", T.TravelOverview) } });
op({ method: "get", path: "/api/v1/travel/trips/{id}/summary", operationId: "getTripSummary", summary: "A trip with its places, expenses and budget", tag: "travel", request: { params: idParam }, responses: { 200: ok("Trip", T.TripDetail) } });
op({ method: "post", path: "/api/v1/travel/trips/{id}/complete", operationId: "completeTrip", summary: "Mark completed; optionally mark places visited and add a My Journey milestone", tag: "travel", request: { params: idParam, ...body(T.CompleteTripRequest) }, responses: { 200: ok("Trip", T.Trip) } });
op({ method: "get", path: "/api/v1/travel/parse-link", operationId: "parseMapLink", summary: "Coordinates and name from a Google or Apple Maps link", tag: "travel", request: { query: z.object({ url: z.string() }) }, responses: { 200: ok("Link", T.ParsedMapLink) } });
op({ method: "get", path: "/api/v1/travel/prefs", operationId: "getTravelPrefs", summary: "Map app, filters and map view", tag: "travel", responses: { 200: ok("Prefs", T.TravelPrefs) } });
op({ method: "patch", path: "/api/v1/travel/prefs", operationId: "updateTravelPrefs", summary: "Change Travel preferences", tag: "travel", request: body(T.TravelPrefs.partial()), responses: { 200: ok("Prefs", T.TravelPrefs) } });
op({ method: "get", path: "/api/v1/travel/export", operationId: "exportTravel", summary: "Every place, trip and expense as JSON", tag: "travel", responses: { 200: { description: "Download" } } });

// Cashflow (docs/adr/0020). Amounts are minor units as strings.
const cf = (method: "get" | "post" | "patch" | "delete", path: string, operationId: string, summary: string, extra: Partial<Op> = {}) =>
  op({ method, path: `/api/v1/cashflow${path}`, operationId, summary, tag: "cashflow", responses: noContent, ...extra } as Op);
const idBody = (schema: z.ZodType) => ({ params: idParam, ...body(schema) });
cf("get", "/profile", "getFinanceProfile", "Reporting currency, currencies, financial year and privacy", { responses: { 200: ok("Profile", C.FinanceProfile) } });
cf("patch", "/profile", "updateFinanceProfile", "Change Cashflow settings", { request: body(C.FinanceProfileInput), responses: { 200: ok("Profile", C.FinanceProfile) } });
cf("get", "/rates", "getRate", "The rate between two currencies on a day: manual, then ECB", { request: { query: C.RateQuery }, responses: { 200: ok("Rate", C.RateAnswer) } });
cf("get", "/rates/history", "getRateHistory", "Daily rates for a chart", { request: { query: C.RateHistoryQuery }, responses: { 200: ok("History", C.RateHistory) } });
cf("get", "/rates/manual", "listManualRates", "Rates you entered", { responses: { 200: ok("Rates", C.ManualRateList) } });
cf("post", "/rates/manual", "saveManualRate", "Add or replace a manual rate", { request: body(C.ManualRateInput), responses: { 201: ok("Rate", C.ManualRate) } });
cf("delete", "/rates/manual/{id}", "deleteManualRate", "Delete a manual rate", { request: { params: idParam } });
cf("get", "/accounts", "listFinAccounts", "Accounts with computed balances", { responses: { 200: ok("Accounts", C.AccountList) } });
cf("post", "/accounts", "createFinAccount", "Add an account", { request: body(C.AccountInput), responses: { 201: ok("Account", C.Account) } });
cf("get", "/accounts/{id}", "getFinAccount", "One account", { request: { params: idParam }, responses: { 200: ok("Account", C.Account) } });
cf("patch", "/accounts/{id}", "updateFinAccount", "Change an account", { request: idBody(C.AccountInput.partial()), responses: { 200: ok("Account", C.Account) } });
cf("delete", "/accounts/{id}", "deleteFinAccount", "Delete an account with no entries", { request: { params: idParam } });
cf("post", "/accounts/{id}/reconcile", "reconcileFinAccount", "Compare with a statement balance", { request: idBody(C.ReconcileRequest), responses: { 200: ok("Reconciliation", C.Reconciliation) } });
cf("get", "/categories", "listFinCategories", "Categories", { responses: { 200: ok("Categories", C.CategoryList) } });
cf("post", "/categories", "createFinCategory", "Add a category", { request: body(C.CategoryInput), responses: { 201: ok("Category", C.Category) } });
cf("patch", "/categories/{id}", "updateFinCategory", "Change a category", { request: idBody(C.CategoryInput.partial()), responses: { 200: ok("Category", C.Category) } });
cf("delete", "/categories/{id}", "deleteFinCategory", "Delete an unused category", { request: { params: idParam } });
cf("get", "/tags", "listFinTags", "Tags in use", { responses: { 200: ok("Tags", C.TagList) } });
cf("post", "/tags", "createFinTag", "Add a tag", { request: body(C.TagInput), responses: { 201: ok("Tag", C.Tag) } });
cf("delete", "/tags/{id}", "deleteFinTag", "Delete a tag", { request: { params: idParam } });
cf("get", "/recipients", "listRecipients", "Saved recipients for money sent abroad", { responses: { 200: ok("Recipients", C.RecipientList) } });
cf("post", "/recipients", "createRecipient", "Add a recipient", { request: body(C.RecipientInput), responses: { 201: ok("Recipient", C.Recipient) } });
cf("patch", "/recipients/{id}", "updateRecipient", "Change a recipient", { request: idBody(C.RecipientInput.partial()), responses: { 200: ok("Recipient", C.Recipient) } });
cf("delete", "/recipients/{id}", "deleteRecipient", "Delete a recipient", { request: { params: idParam } });
cf("get", "/transactions", "listTxns", "Search and filter entries, with totals", { request: { query: C.TxnQuery }, responses: { 200: ok("Entries", C.TxnList) } });
cf("post", "/transactions", "createTxn", "Add any of the 12 kinds of transaction", { request: body(C.TxnCreate), responses: { 201: ok("Created, with linked entries", C.TxnCreated) } });
cf("post", "/transactions/bulk", "bulkTxns", "Categorise, tag, reconcile, delete or restore many", { request: body(C.BulkTxnRequest), responses: { 200: ok("Result", C.BulkResult) } });
cf("get", "/transactions/{id}", "getTxn", "One entry with the entries recorded with it", { request: { params: idParam }, responses: { 200: ok("Entry", C.TxnCreated) } });
cf("patch", "/transactions/{id}", "updateTxn", "Change an entry; linked amounts stay as they are", { request: idBody(C.TxnPatch), responses: { 200: ok("Entry", C.Txn) } });
cf("delete", "/transactions/{id}", "deleteTxn", "Move an entry and its linked entries to Recently deleted", { request: { params: idParam } });
cf("post", "/transactions/{id}/restore", "restoreTxn", "Restore from Recently deleted", { request: { params: idParam }, responses: { 200: ok("Entry", C.Txn) } });
cf("post", "/transactions/{id}/receive", "receiveTxn", "Mark money in transit as received", { request: idBody(C.ReceiveRequest), responses: { 200: ok("Entry", C.Txn) } });
cf("get", "/budgets", "listBudgets", "Budgets with this cycle's spending", { request: { query: z.object({ date: z.string().optional() }) }, responses: { 200: ok("Budgets", C.BudgetList) } });
cf("post", "/budgets", "createBudget", "Add a budget", { request: body(C.BudgetInput), responses: { 201: ok("Budget", C.Budget) } });
cf("get", "/budgets/{id}", "getBudget", "A budget's cycle", { request: { params: idParam, query: z.object({ date: z.string().optional() }) }, responses: { 200: ok("Status", C.BudgetStatus) } });
cf("patch", "/budgets/{id}", "updateBudget", "Change a budget", { request: idBody(C.BudgetInput.partial()), responses: { 200: ok("Budget", C.Budget) } });
cf("delete", "/budgets/{id}", "deleteBudget", "Delete a budget", { request: { params: idParam } });
cf("post", "/budgets/{id}/move", "moveBudget", "Move planned money between lines for one cycle", { request: idBody(C.BudgetMoveInput), responses: { 200: ok("Status", C.BudgetStatus) } });
cf("get", "/funds", "listFunds", "Savings, emergency and sinking funds", { responses: { 200: ok("Funds", C.FundList) } });
cf("post", "/funds", "createFund", "Add a fund", { request: body(C.FundInput), responses: { 201: ok("Fund", C.Fund) } });
cf("patch", "/funds/{id}", "updateFund", "Change a fund", { request: idBody(C.FundInput.partial()), responses: { 200: ok("Fund", C.Fund) } });
cf("delete", "/funds/{id}", "deleteFund", "Delete a fund", { request: { params: idParam } });
cf("get", "/pay-schedules", "listPaySchedules", "Expected pay", { responses: { 200: ok("Schedules", C.PayScheduleList) } });
cf("post", "/pay-schedules", "createPaySchedule", "Add a pay schedule", { request: body(C.PayScheduleInput), responses: { 201: ok("Schedule", C.PaySchedule) } });
cf("patch", "/pay-schedules/{id}", "updatePaySchedule", "Change a pay schedule", { request: idBody(C.PayScheduleInput.partial()), responses: { 200: ok("Schedule", C.PaySchedule) } });
cf("delete", "/pay-schedules/{id}", "deletePaySchedule", "Delete a pay schedule", { request: { params: idParam } });
cf("get", "/safe-to-spend", "getSafeToSpend", "Free money until the next pay day, after bills and savings", { responses: { 200: ok("Safe to spend", C.SafeToSpend) } });
cf("post", "/afford", "checkAfford", "Can I spend this?", { request: body(C.AffordRequest), responses: { 200: ok("Answer", C.AffordAnswer) } });
cf("get", "/forecast", "getForecast", "Three months ahead", { responses: { 200: ok("Forecast", C.Forecast) } });
cf("get", "/bills", "listBills", "Bills and subscriptions, with the next 90 days", { responses: { 200: ok("Bills", C.BillList) } });
cf("post", "/bills", "createBill", "Add a bill or subscription", { request: body(C.BillInput), responses: { 201: ok("Bill", C.Bill) } });
cf("get", "/bills/{id}", "getBill", "One bill with its history", { request: { params: idParam }, responses: { 200: ok("Bill", C.Bill) } });
cf("patch", "/bills/{id}", "updateBill", "Change a bill", { request: idBody(C.BillInput.partial()), responses: { 200: ok("Bill", C.Bill) } });
cf("delete", "/bills/{id}", "deleteBill", "Delete a bill (archived when it has payments)", { request: { params: idParam } });
cf("post", "/occurrences/{id}/pay", "payOccurrence", "Record a payment for a due bill (no money moves)", { request: idBody(C.PayOccurrence), responses: { 201: ok("Entry", C.TxnCreated) } });
cf("post", "/occurrences/{id}/skip", "skipOccurrence", "Skip one due date", { request: { params: idParam }, responses: { 200: ok("Bill", C.Bill) } });
cf("post", "/occurrences/{id}/reschedule", "rescheduleOccurrence", "Move one due date", { request: idBody(C.RescheduleOccurrence), responses: { 200: ok("Bill", C.Bill) } });
cf("get", "/debts", "listDebts", "Money lent and borrowed", { responses: { 200: ok("Debts", C.DebtList) } });
cf("post", "/debts", "createDebt", "Record an existing debt", { request: body(C.DebtInput), responses: { 201: ok("Debt", C.Debt) } });
cf("get", "/debts/{id}", "getDebt", "One debt with what is still owed", { request: { params: idParam }, responses: { 200: ok("Debt", C.Debt) } });
cf("patch", "/debts/{id}", "updateDebt", "Change a debt", { request: idBody(C.DebtInput.partial()), responses: { 200: ok("Debt", C.Debt) } });
cf("delete", "/debts/{id}", "deleteDebt", "Delete a debt with no entries", { request: { params: idParam } });
cf("get", "/debts/{id}/schedule", "getDebtSchedule", "Month-by-month plan; ?payment= to try a different amount", { request: { params: idParam, query: z.object({ payment: z.string().optional() }) }, responses: { 200: ok("Schedule", C.DebtSchedule) } });
cf("post", "/debts/{id}/reminder", "draftDebtReminder", "A friendly reminder to copy; nothing is sent", { request: { params: idParam }, responses: { 200: ok("Draft", C.ReminderDraft) } });
cf("post", "/debts/payoff", "planPayoff", "Snowball or avalanche across your debts", { request: body(C.PayoffRequest), responses: { 200: ok("Plan", C.PayoffPlan) } });
cf("get", "/overview", "getCashflowOverview", "This month, safe to spend, bills due and budgets", { responses: { 200: ok("Overview", C.Overview) } });
cf("get", "/insights", "getInsights", "Spending by category, tag, payee and month", { request: { query: z.object({ from: z.string().optional(), to: z.string().optional() }) }, responses: { 200: ok("Insights", C.Insights) } });
cf("get", "/reports", "listSavedReports", "Saved reports", { responses: { 200: ok("Reports", C.SavedReportList) } });
cf("post", "/reports", "createSavedReport", "Save a report", { request: body(C.SavedReportInput), responses: { 201: ok("Report", C.SavedReport) } });
cf("patch", "/reports/{id}", "updateSavedReport", "Change a saved report", { request: idBody(C.SavedReportInput.partial()), responses: { 200: ok("Report", C.SavedReport) } });
cf("delete", "/reports/{id}", "deleteSavedReport", "Delete a saved report", { request: { params: idParam } });
cf("post", "/reports/run", "runReport", "Run a report definition", { request: body(C.ReportDefinition), responses: { 200: ok("Result", C.ReportResult) } });
cf("post", "/imports/preview", "previewImport", "Headers, sample rows and a column guess", { request: body(C.ImportPreviewRequest), responses: { 200: ok("Preview", C.ImportPreview) } });
cf("get", "/imports", "listImports", "Recent statement imports", { responses: { 200: ok("Imports", C.ImportList) } });
cf("post", "/imports", "createImport", "Read a statement for review; nothing is recorded yet", { request: body(C.ImportCreate), responses: { 201: ok("Import", C.ImportBatch) } });
cf("get", "/imports/{id}", "getImport", "An import under review", { request: { params: idParam }, responses: { 200: ok("Import", C.ImportBatch) } });
cf("patch", "/imports/{id}", "updateImportRows", "Skip rows or set their category", { request: idBody(C.ImportRowsPatch), responses: { 200: ok("Import", C.ImportBatch) } });
cf("delete", "/imports/{id}", "discardImport", "Discard an import", { request: { params: idParam } });
cf("post", "/imports/{id}/commit", "commitImport", "Record the new rows and reconcile", { request: { params: idParam }, responses: { 200: ok("Result", C.ImportCommitted) } });
cf("get", "/export", "exportCashflow", "Transactions, budgets or debts as CSV or Excel", { request: { query: C.ExportQuery },
  responses: { 200: { description: "File", content: { "text/csv": { schema: z.string() }, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { schema: z.string() } } } } });

// Wealth (docs/adr/0021): net worth from Cashflow plus assets and liabilities.
const wl = (method: "get" | "post" | "patch" | "delete", path: string, operationId: string, summary: string, extra: Partial<Op> = {}) =>
  op({ method, path: `/api/v1/wealth${path}`, operationId, summary, tag: "wealth", responses: noContent, ...extra } as Op);
wl("get", "/overview", "getWealthOverview", "Net worth, liquid net worth, allocation, history and goals", { responses: { 200: ok("Overview", W.WealthOverview) } });
wl("get", "/assets", "listAssets", "Assets with their latest value", { responses: { 200: ok("Assets", W.AssetList) } });
wl("post", "/assets", "createAsset", "Add an asset, optionally with its value", { request: body(W.AssetInput), responses: { 201: ok("Asset", W.Asset) } });
wl("get", "/assets/{id}", "getAsset", "One asset with its valuations", { request: { params: idParam }, responses: { 200: ok("Asset", W.Asset) } });
wl("patch", "/assets/{id}", "updateAsset", "Change an asset", { request: { params: idParam, ...body(W.AssetInput.partial()) }, responses: { 200: ok("Asset", W.Asset) } });
wl("delete", "/assets/{id}", "deleteAsset", "Delete an asset and its valuations", { request: { params: idParam } });
wl("post", "/assets/{id}/valuations", "addValuation", "Record a value on a date", { request: { params: idParam, ...body(W.ValuationInput) }, responses: { 201: ok("Asset", W.Asset) } });
wl("delete", "/assets/{id}/valuations/{valuationId}", "deleteValuation", "Delete a valuation", { request: { params: z.object({ id: z.string(), valuationId: z.string() }) }, responses: { 200: ok("Asset", W.Asset) } });
wl("get", "/liabilities", "listLiabilities", "Liabilities that are not Cashflow debts or cards", { responses: { 200: ok("Liabilities", W.LiabilityList) } });
wl("post", "/liabilities", "createLiability", "Add a liability", { request: body(W.LiabilityInput), responses: { 201: ok("Liability", W.Liability) } });
wl("patch", "/liabilities/{id}", "updateLiability", "Change a liability", { request: { params: idParam, ...body(W.LiabilityInput.partial()) }, responses: { 200: ok("Liability", W.Liability) } });
wl("delete", "/liabilities/{id}", "deleteLiability", "Delete a liability", { request: { params: idParam } });
wl("get", "/goals", "listWealthGoals", "Net worth goals with progress", { responses: { 200: ok("Goals", W.GoalList) } });
wl("post", "/goals", "createWealthGoal", "Add a goal", { request: body(W.GoalInput), responses: { 201: ok("Goal", W.Goal) } });
wl("patch", "/goals/{id}", "updateWealthGoal", "Change a goal", { request: { params: idParam, ...body(W.GoalInput.partial()) }, responses: { 200: ok("Goal", W.Goal) } });
wl("delete", "/goals/{id}", "deleteWealthGoal", "Delete a goal", { request: { params: idParam } });
wl("post", "/goals/{id}/milestone", "addGoalMilestone", "Add the goal to My Journey, once", { request: { params: idParam }, responses: { 200: ok("Goal", W.Goal) } });
wl("post", "/snapshots", "takeNetWorthSnapshot", "Record this month's net worth now", { responses: { 201: ok("Snapshot", W.Snapshot) } });
wl("get", "/export", "exportWealth", "Assets, liabilities, goals and snapshots as JSON", { responses: { 200: { description: "Download" } } });

collection("journey", "milestones", "Milestone", J.MilestoneInput, J.Milestone, true);
collection("journey", "goals", "Goal", J.GoalInput, J.Goal);
collection("journey", "chapters", "Chapter", J.ChapterInput, J.Chapter, true);
collection("journey", "skills", "Skill", J.SkillInput, J.Skill);
collection("journey", "reviews", "Annual review", J.ReviewInput, J.Review);
op({ method: "get", path: "/api/v1/journey/overview", operationId: "getJourneyOverview", summary: "Milestones, goals, chapters and Realm landmark counts", tag: "journey", responses: { 200: ok("Overview", J.JourneyOverview) } });
op({ method: "post", path: "/api/v1/journey/goals/{id}/to-task", operationId: "goalStepToTask", summary: "Make a To-Do task from a goal step", tag: "journey", request: { params: idParam, ...body(J.StepToTaskRequest) }, responses: { 201: ok("Task made", z.object({ goal: J.Goal, taskId: z.string() })) } });
op({ method: "get", path: "/api/v1/journey/prefs", operationId: "getJourneyPrefs", summary: "Realm appearance", tag: "journey", responses: { 200: ok("Prefs", J.JourneyPrefs) } });
op({ method: "patch", path: "/api/v1/journey/prefs", operationId: "updateJourneyPrefs", summary: "Change the Realm appearance", tag: "journey", request: body(J.JourneyPrefs.partial()), responses: { 200: ok("Prefs", J.JourneyPrefs) } });
op({ method: "get", path: "/api/v1/journey/export", operationId: "exportJourney", summary: "Everything in My Journey as JSON", tag: "journey", responses: { 200: { description: "Download" } } });

// Membership (docs/adr/0017)
registry.registerPath({ method: "get", path: "/api/v1/plans", operationId: "listPlans", summary: "Public plans for the membership preview (no sign-in)", tags: ["membership"], responses: { 200: ok("Plans", M.PublicPlans) } });
op({ method: "get", path: "/api/v1/me/membership", operationId: "getMembership", summary: "Your plan, features, limits and usage", tag: "membership", responses: { 200: ok("Membership", M.MembershipStatus) } });
op({ method: "post", path: "/api/v1/me/membership", operationId: "choosePlan", summary: "Choose a plan (only Free until checkout exists)", tag: "membership", request: body(M.ChoosePlanRequest), responses: { 200: ok("Membership", M.MembershipStatus) } });

// Admin console (docs/adr/0017): admins with two-step verification only; never module data.
const keyParam = z.object({ key: z.string() });
op({ method: "get", path: "/api/v1/admin/dashboard", operationId: "adminDashboard", summary: "Account and plan counts", tag: "admin", responses: { 200: ok("Dashboard", M.AdminDashboard) } });
op({ method: "get", path: "/api/v1/admin/users", operationId: "adminListUsers", summary: "Accounts (email, dates, plan, status)", tag: "admin", request: { query: z.object({ q: z.string().optional(), cursor: z.string().optional() }) }, responses: { 200: ok("Accounts", M.AdminUserList) } });
op({ method: "put", path: "/api/v1/admin/users/{id}/membership", operationId: "adminGrantMembership", summary: "Grant a trial or complimentary membership", tag: "admin", request: { params: idParam, ...body(M.GrantMembership) }, responses: { 200: ok("Done", z.object({ ok: z.boolean() })) } });
op({ method: "delete", path: "/api/v1/admin/users/{id}/membership", operationId: "adminRevokeMembership", summary: "Return an account to Free", tag: "admin", request: { params: idParam }, responses: noContent });
op({ method: "delete", path: "/api/v1/admin/users/{id}/sessions", operationId: "adminRevokeSessions", summary: "Sign an account out everywhere", tag: "admin", request: { params: idParam }, responses: { 200: ok("Revoked", z.object({ revoked: z.int() })) } });
op({ method: "put", path: "/api/v1/admin/users/{id}/status", operationId: "adminSetDisabled", summary: "Turn sign-in off or on", tag: "admin", request: { params: idParam, ...body(M.SetDisabled) }, responses: { 200: ok("Done", z.object({ ok: z.boolean() })) } });
op({ method: "get", path: "/api/v1/admin/plans", operationId: "adminListPlans", summary: "Plans and entitlements", tag: "admin", responses: { 200: ok("Plans", z.object({ plans: z.array(M.AdminPlan) })) } });
op({ method: "patch", path: "/api/v1/admin/plans/{key}", operationId: "adminUpdatePlan", summary: "Edit a plan", tag: "admin", request: { params: keyParam, ...body(M.PlanInput) }, responses: { 200: ok("Plan", M.AdminPlan) } });
op({ method: "get", path: "/api/v1/admin/config", operationId: "adminGetConfig", summary: "Registration, checkout and announcement", tag: "admin", responses: { 200: ok("Config", M.AppConfigSchema) } });
op({ method: "patch", path: "/api/v1/admin/config", operationId: "adminUpdateConfig", summary: "Change registration, checkout or announcement", tag: "admin", request: body(M.AppConfigInput), responses: { 200: ok("Config", M.AppConfigSchema) } });
op({ method: "get", path: "/api/v1/admin/promotions", operationId: "adminListPromotions", summary: "Promotions (display only)", tag: "admin", responses: { 200: ok("Promotions", z.object({ promotions: z.array(M.PromotionSchema) })) } });
op({ method: "post", path: "/api/v1/admin/promotions", operationId: "adminCreatePromotion", summary: "Add a promotion", tag: "admin", request: body(M.PromotionInput), responses: { 200: ok("Promotion", M.PromotionSchema) } });
op({ method: "patch", path: "/api/v1/admin/promotions/{id}", operationId: "adminUpdatePromotion", summary: "Change a promotion", tag: "admin", request: { params: idParam, ...body(M.PromotionInput) }, responses: { 200: ok("Promotion", M.PromotionSchema) } });
op({ method: "delete", path: "/api/v1/admin/promotions/{id}", operationId: "adminDeletePromotion", summary: "Remove a promotion", tag: "admin", request: { params: idParam }, responses: noContent });
op({ method: "get", path: "/api/v1/admin/audit", operationId: "adminAuditLog", summary: "Every admin action, newest first", tag: "admin", request: { query: z.object({ cursor: z.string().optional() }) }, responses: { 200: ok("Audit log", z.object({ entries: z.array(M.AuditEntry), nextCursor: z.string().nullable() })) } });
