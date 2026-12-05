/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, type App } from "vue";
import { swalAlert } from "@/shared/utils/swal";
import RichEditorRuntime from "./RichEditorRuntime.vue";

const mocks = vi.hoisted(() => ({ editors: [] as Array<{ editor: any; choose: () => void; remove: () => void }> }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn() }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("tinymce/tinymce", () => ({}));
vi.mock("tinymce/themes/silver/theme", () => ({}));
vi.mock("tinymce/models/dom/model", () => ({}));
vi.mock("tinymce/icons/default/icons", () => ({}));
vi.mock("tinymce/skins/ui/oxide/skin.min.css", () => ({}));
vi.mock("tinymce/plugins/help/plugin", () => ({}));
vi.mock("tinymce/plugins/help/js/i18n/keynav/en", () => ({}));
vi.mock("tinymce/plugins/help/js/i18n/keynav/ko_KR", () => ({}));
vi.mock("tinymce/plugins/quickbars/plugin", () => ({}));
vi.mock("tinymce/plugins/searchreplace/plugin", () => ({}));
vi.mock("tinymce/plugins/link/plugin", () => ({}));
vi.mock("tinymce/plugins/autolink/plugin", () => ({}));
vi.mock("tinymce/plugins/table/plugin", () => ({}));
vi.mock("tinymce/plugins/lists/plugin", () => ({}));
vi.mock("tinymce/plugins/advlist/plugin", () => ({}));
vi.mock("tinymce/plugins/emoticons/plugin", () => ({}));
vi.mock("tinymce/plugins/visualchars/plugin", () => ({}));
vi.mock("tinymce/plugins/visualblocks/plugin", () => ({}));
vi.mock("tinymce/plugins/pagebreak/plugin", () => ({}));
vi.mock("tinymce/plugins/code/plugin", () => ({}));
vi.mock("tinymce/plugins/codesample/plugin", () => ({}));
vi.mock("@tinymce/tinymce-vue", () => ({ default: {
  props: ["init"],
  setup(props: { init: { setup: (editor: unknown) => void } }) {
    let choose = () => {};
    let remove = () => {};
    const editor = {
      on: (event: string, fn: () => void) => { if (event === "remove") remove = fn; },
      execCommand: vi.fn(),
      ui: { registry: { addButton: (name: string, spec: { onAction: () => void }) => {
        if (name === "custom_image") choose = spec.onAction;
      } } },
    };
    props.init.setup(editor);
    mocks.editors.push({ editor, choose: () => choose(), remove: () => remove() });
    return () => null;
  },
} }));

const FIXTURE_UPLOAD = { rslt: true, rsltObj: { url: "/fixture.png", orgnFileNm: "FIXTURE_IMAGE.png" } };
const FIXTURE_FAILURE = "FIXTURE_UPLOAD_FAILURE";
const hostSession = ref(1);
const showA = ref(true);
let root: HTMLDivElement;
let app: App;
let fetchResponse: ReturnType<typeof vi.fn>;
let finish: (value: unknown) => void;
let fail: (reason: unknown) => void;
let json: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  mocks.editors.length = 0;
  vi.mocked(swalAlert).mockClear();
  hostSession.value = 1; showA.value = true;
  const promise = new Promise((yes, no) => { finish = yes; fail = no; });
  fetchResponse = vi.fn().mockReturnValue(promise);
  json = vi.fn();
  vi.stubGlobal("fetch", fetchResponse);
  root = document.createElement("div"); document.body.append(root);
  app = createApp({ render: () => [
    h("div", { class: "modal", id: "fixture-a" }, [showA.value ? h(RichEditorRuntime, { uploadSession: hostSession.value }) : null]),
    h("div", { class: "modal", id: "fixture-b" }, [h(RichEditorRuntime)]),
  ] });
  app.mount(root);
  await nextTick();
});

afterEach(() => { app.unmount(); root.remove(); vi.unstubAllGlobals(); delete (window as any).tinymce; });

function beginUpload() {
  const input = root.querySelector<HTMLInputElement>("#fixture-a input[type=file]")!;
  (window as any).tinymce = { activeEditor: mocks.editors[0].editor };
  mocks.editors[0].choose();
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["fixture"], "FIXTURE_IMAGE.png", { type: "image/png" })] });
  input.dispatchEvent(new Event("change"));
  expect(fetchResponse).toHaveBeenCalledTimes(1);
  expect(fetchResponse).toHaveBeenCalledWith("/api/file/file-upload", expect.objectContaining({ method: "POST" }));
}

async function settle() { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); }

it.each(["current", "focus", "dismiss", "replace", "reopen", "remove"])("정상 응답은 살아 있는 최초 편집 세션에만 적용한다 (%s)", async scenario => {
  beginUpload();
  const [origin, other] = mocks.editors;
  if (scenario === "focus" || scenario === "reopen") (window as any).tinymce.activeEditor = other.editor;
  if (scenario === "dismiss") root.querySelector("#fixture-a")!.dispatchEvent(new Event("hide.bs.modal"));
  if (scenario === "replace") hostSession.value++;
  if (scenario === "remove") origin.remove();
  if (scenario === "reopen") { showA.value = false; await nextTick(); showA.value = true; await nextTick(); }
  await nextTick();
  json.mockResolvedValue(FIXTURE_UPLOAD);
  finish({ json });
  await settle();
  if (scenario === "current" || scenario === "focus") {
    expect(origin.editor.execCommand).toHaveBeenCalledTimes(1);
    expect(origin.editor.execCommand).toHaveBeenCalledWith("mceInsertContent", true, expect.stringContaining(FIXTURE_UPLOAD.rsltObj.url));
  } else {
    expect(origin.editor.execCommand).not.toHaveBeenCalled();
  }
  for (const target of mocks.editors.slice(1)) expect(target.editor.execCommand).not.toHaveBeenCalled();
  expect(swalAlert).not.toHaveBeenCalled();
});

it.each(["current", "dismiss", "replace"])("살아 있는 편집 세션만 실패를 표시한다 (%s)", async scenario => {
  beginUpload();
  if (scenario === "dismiss") root.querySelector("#fixture-a")!.dispatchEvent(new Event("hide.bs.modal"));
  if (scenario === "replace") hostSession.value++;
  await nextTick();
  if (scenario === "replace") fail(new Error(FIXTURE_FAILURE));
  else { json.mockResolvedValue({ rslt: false, message: FIXTURE_FAILURE }); finish({ json }); }
  await settle();
  if (scenario === "current") expect(swalAlert).toHaveBeenCalledWith(FIXTURE_FAILURE);
  else expect(swalAlert).not.toHaveBeenCalled();
  for (const target of mocks.editors) expect(target.editor.execCommand).not.toHaveBeenCalled();
});
