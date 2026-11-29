var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// node_modules/@brotskyllc/prompt-this-spot/src/server.ts
var server_exports = {};
__export(server_exports, {
  LINEAR_GRAPHQL_URL: () => LINEAR_GRAPHQL_URL,
  LinearApiError: () => LinearApiError,
  copyScreenshotToLinear: () => copyScreenshotToLinear,
  createLinearIssue: () => createLinearIssue,
  createLinearIssueRoute: () => createLinearIssueRoute,
  isCopyableScreenshotUrl: () => isCopyableScreenshotUrl,
  parseLinearIssueDraft: () => parseLinearIssueDraft
});
module.exports = __toCommonJS(server_exports);

// node_modules/@brotskyllc/prompt-this-spot/src/server/linearGraphql.ts
var LINEAR_GRAPHQL_URL = "https://api.linear.app/graphql";
var REQUEST_TIMEOUT_MS = 2e4;
var LinearApiError = class extends Error {
  name = "LinearApiError";
};
var linearGraphql = async (apiKey, query, variables, fetchImpl = fetch) => {
  let response;
  try {
    response = await fetchImpl(LINEAR_GRAPHQL_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: apiKey },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new LinearApiError("Couldn't reach Linear. Try again.");
  }
  let body = null;
  try {
    body = await response.json();
  } catch {
  }
  const firstError = body?.errors?.[0];
  if (firstError) {
    throw new LinearApiError(
      firstError.extensions?.userPresentableMessage ?? firstError.message ?? "Linear rejected the request."
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new LinearApiError("Linear rejected the API key.");
  }
  if (!response.ok || !body?.data) {
    throw new LinearApiError(`Linear returned an error (${response.status}).`);
  }
  return body.data;
};

// node_modules/@brotskyllc/prompt-this-spot/src/server/copyScreenshotToLinear.ts
var MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024;
var DOWNLOAD_TIMEOUT_MS = 15e3;
var FILE_UPLOAD = `
  mutation PromptThisSpotFileUpload($contentType: String!, $filename: String!, $size: Int!) {
    fileUpload(contentType: $contentType, filename: $filename, size: $size) {
      success
      uploadFile {
        uploadUrl
        assetUrl
        headers { key value }
      }
    }
  }
`;
var parseUrl = (value) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};
var isCopyableScreenshotUrl = (url, allowedPrefixes) => {
  const target = parseUrl(url);
  if (target?.protocol !== "https:" || target.username || target.password) {
    return false;
  }
  return allowedPrefixes.some((prefix) => {
    const allowed = parseUrl(prefix);
    return allowed?.protocol === "https:" && allowed.origin === target.origin && target.pathname.startsWith(allowed.pathname);
  });
};
var download = async (url, fetchImpl) => {
  const response = await fetchImpl(url, {
    redirect: "error",
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
  });
  if (!response.ok) {
    throw new Error(`Screenshot download failed (${response.status})`);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) {
    throw new Error("Screenshot URL did not return an image");
  }
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_SCREENSHOT_BYTES) {
    throw new Error("Screenshot is too large to copy");
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_SCREENSHOT_BYTES) {
    throw new Error("Screenshot is too large to copy");
  }
  return { bytes, contentType: contentType.split(";")[0] ?? "image/png" };
};
var filenameFor = (url, contentType) => {
  const last = new URL(url).pathname.split("/").pop() ?? "";
  if (/^[\w.-]+\.\w+$/.test(last)) {
    return last;
  }
  return `screenshot.${contentType.split("/")[1] ?? "png"}`;
};
var copyScreenshotToLinear = async (apiKey, url, fetchImpl = fetch) => {
  const { bytes, contentType } = await download(url, fetchImpl);
  const { fileUpload } = await linearGraphql(
    apiKey,
    FILE_UPLOAD,
    {
      contentType,
      filename: filenameFor(url, contentType),
      size: bytes.byteLength
    },
    fetchImpl
  );
  const target = fileUpload.uploadFile;
  if (!fileUpload.success || !target) {
    throw new LinearApiError("Linear didn't accept the screenshot.");
  }
  const headers = new Headers({
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=31536000"
  });
  for (const { key, value } of target.headers) {
    headers.set(key, value);
  }
  const put = await fetchImpl(target.uploadUrl, {
    method: "PUT",
    headers,
    body: bytes,
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
  });
  if (!put.ok) {
    throw new Error(`Screenshot upload to Linear failed (${put.status})`);
  }
  return target.assetUrl;
};

// node_modules/@brotskyllc/prompt-this-spot/src/server/createLinearIssue.ts
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var TEAM_BY_KEY = `
  query PromptThisSpotTeam($key: String!) {
    teams(filter: { key: { eq: $key } }, first: 1) { nodes { id } }
  }
`;
var ISSUE_CREATE = `
  mutation PromptThisSpotIssueCreate($input: IssueCreateInput!) {
    issueCreate(input: $input) {
      success
      issue { identifier url }
    }
  }
`;
var resolveTeamId = async (apiKey, team, fetchImpl) => {
  if (UUID.test(team)) {
    return team;
  }
  const { teams } = await linearGraphql(
    apiKey,
    TEAM_BY_KEY,
    { key: team },
    fetchImpl
  );
  const id = teams.nodes[0]?.id;
  if (!id) {
    throw new LinearApiError(`No Linear team has the key "${team}".`);
  }
  return id;
};
var copyScreenshots = async (draft, options, fetchImpl) => {
  const prefixes = options.copyScreenshotsFrom ?? [];
  let description = draft.description;
  const urls = new Set(draft.screenshots.map((shot) => shot.url));
  for (const url of urls) {
    if (!isCopyableScreenshotUrl(url, prefixes)) {
      continue;
    }
    try {
      const assetUrl = await copyScreenshotToLinear(
        options.apiKey,
        url,
        fetchImpl
      );
      description = description.split(url).join(assetUrl);
    } catch (error) {
      options.onScreenshotCopyError?.(url, error);
    }
  }
  return description;
};
var createLinearIssue = async (draft, options) => {
  const fetchImpl = options.fetch ?? fetch;
  const teamId = await resolveTeamId(options.apiKey, options.team, fetchImpl);
  const description = await copyScreenshots(draft, options, fetchImpl);
  const { issueCreate } = await linearGraphql(
    options.apiKey,
    ISSUE_CREATE,
    {
      input: {
        teamId,
        title: draft.title,
        description,
        ...options.labelIds?.length ? { labelIds: options.labelIds } : {},
        ...options.projectId ? { projectId: options.projectId } : {},
        ...options.stateId ? { stateId: options.stateId } : {}
      }
    },
    fetchImpl
  );
  if (!issueCreate.success || !issueCreate.issue) {
    throw new LinearApiError("Linear didn't create the ticket.");
  }
  return {
    identifier: issueCreate.issue.identifier,
    url: issueCreate.issue.url
  };
};

// node_modules/@brotskyllc/prompt-this-spot/src/server/createLinearIssueRoute.ts
var MAX_TITLE_LENGTH = 255;
var MAX_DESCRIPTION_LENGTH = 1e5;
var MAX_SCREENSHOTS = 30;
var fail = (status, error) => Response.json({ error }, { status });
var isString = (value) => typeof value === "string";
var parseLinearIssueDraft = (body) => {
  if (typeof body !== "object" || body === null) {
    return "Expected a ticket draft.";
  }
  const { title, description, screenshots, pageUrl } = body;
  if (!isString(title) || title.trim().length === 0) {
    return "The ticket needs a title.";
  }
  if (title.length > MAX_TITLE_LENGTH) {
    return `Keep the title under ${MAX_TITLE_LENGTH} characters.`;
  }
  if (!isString(description) || description.length > MAX_DESCRIPTION_LENGTH) {
    return "The ticket description is missing or too long.";
  }
  if (!Array.isArray(screenshots) || screenshots.length > MAX_SCREENSHOTS || !screenshots.every(
    (shot) => typeof shot === "object" && shot !== null && isString(shot.url) && isString(shot.label)
  )) {
    return "The ticket's screenshot list is invalid.";
  }
  if (pageUrl !== void 0 && !isString(pageUrl)) {
    return "The page URL is invalid.";
  }
  return {
    title: title.trim(),
    description,
    screenshots: screenshots.map(({ url, label }) => ({ url, label })),
    ...pageUrl ? { pageUrl } : {}
  };
};
var createLinearIssueRoute = ({
  authorize,
  apiKey,
  team,
  logError = (message, context) => {
    console.error(`[prompt-this-spot] ${message}`, context);
  },
  ...options
}) => async (request) => {
  if (request.method !== "POST") {
    return fail(405, "Use POST.");
  }
  if (!await authorize(request)) {
    return fail(403, "You can't create Linear tickets here.");
  }
  if (!apiKey || !team) {
    return fail(503, "Linear isn't set up for this app yet.");
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "Expected a JSON ticket draft.");
  }
  const draft = parseLinearIssueDraft(body);
  if (typeof draft === "string") {
    return fail(400, draft);
  }
  try {
    const issue = await createLinearIssue(draft, {
      ...options,
      apiKey,
      team,
      onScreenshotCopyError: options.onScreenshotCopyError ?? ((url, error) => logError("Couldn't copy a screenshot into Linear", {
        url,
        error: String(error)
      }))
    });
    return Response.json(issue);
  } catch (error) {
    if (error instanceof LinearApiError) {
      return fail(502, error.message);
    }
    logError("Creating a Linear ticket failed", { error: String(error) });
    return fail(500, "Couldn't create the Linear ticket.");
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LINEAR_GRAPHQL_URL,
  LinearApiError,
  copyScreenshotToLinear,
  createLinearIssue,
  createLinearIssueRoute,
  isCopyableScreenshotUrl,
  parseLinearIssueDraft
});
