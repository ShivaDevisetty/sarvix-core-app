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
import { CalendarInput, CalendarList, CalendarSchema, Event, EventInput, OccurrenceList } from "./calendar";
import { LocalDate } from "./common";
import { HomeResponse } from "./home";
import { Note, NoteInput, NoteList, NoteView } from "./notes";
import { AppNotification, NotificationList, PushConfig, PushSubscriptionInput, SnoozeRequest } from "./notifications";
import { RegionsResponse } from "./regions";
import { SearchResponse } from "./search";
import { BulkTaskRequest, Task, TaskInput, TaskList, TaskView } from "./todo";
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
