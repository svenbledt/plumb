// Portable scroll-as-playhead runtime for 3D scrolling worlds: storyboard and blob-preloaded video modes.
const clamp01 = (n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

export function mapScrollToChapter(progress, chapters) {
  if (!Array.isArray(chapters) || chapters.length === 0) {
    throw new Error("chapters must be a non-empty array");
  }
  const globalProgress = clamp01(progress);
  const weights = chapters.map((c) => (Number.isFinite(c.weight) && c.weight > 0 ? c.weight : 1));
  const total = weights.reduce((sum, w) => sum + w, 0);
  let cursor = 0;

  for (let i = 0; i < chapters.length; i += 1) {
    const span = weights[i] / total;
    const end = i === chapters.length - 1 ? 1 : cursor + span;
    if (globalProgress <= end || i === chapters.length - 1) {
      const localProgress = span > 0 ? clamp01((globalProgress - cursor) / span) : 0;
      return { index: i, chapter: chapters[i], localProgress, globalProgress };
    }
    cursor = end;
  }
  return { index: chapters.length - 1, chapter: chapters.at(-1), localProgress: 1, globalProgress };
}

export function selectChapterSource(chapter, isMobile) {
  if (!chapter) return null;
  if (isMobile && chapter.mobileSrc) return chapter.mobileSrc;
  return chapter.src ?? chapter.poster ?? null;
}

export function createScrollWorld(options) {
  const {
    container,
    chapters,
    mode = "storyboard",
    mobileBreakpoint = 768,
    onChapterChange,
    onProgress,
  } = options ?? {};

  if (!container) throw new Error("container is required");
  if (!Array.isArray(chapters) || chapters.length === 0) throw new Error("chapters must be a non-empty array");

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const mobileQuery = window.matchMedia(`(max-width: ${mobileBreakpoint}px)`);
  const blobUrls = new Map();
  const loading = new Set();
  const failedUrls = new Set();
  const videos = new Map();

  let rafId = 0;
  let lastIndex = -1;
  let destroyed = false;
  let state = {
    index: 0,
    chapterId: chapters[0].id,
    localProgress: 0,
    globalProgress: 0,
    isMobile: mobileQuery.matches,
    reducedMotion: reducedQuery.matches,
    effectiveMode: reducedQuery.matches ? "storyboard" : mode,
    activeSource: selectChapterSource(chapters[0], mobileQuery.matches),
  };

  let mediaLayer = container.querySelector("[data-scroll-world-media]");
  const ownsMediaLayer = !mediaLayer;
  if (!mediaLayer) {
    mediaLayer = document.createElement("div");
    mediaLayer.dataset.scrollWorldMedia = "true";
    mediaLayer.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;";
    container.prepend(mediaLayer);
  }

  const imgEl = document.createElement("img");
  imgEl.alt = "";
  imgEl.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;";
  mediaLayer.append(imgEl);

  const canvasEl = document.createElement("canvas");
  canvasEl.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:none;";
  mediaLayer.append(canvasEl);

  function seekVideo(video, localProgress) {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      const target = clamp01(localProgress) * video.duration;
      if (Math.abs(video.currentTime - target) > 0.01) video.currentTime = target;
    }
  }

  // Blob URLs keep browser video seeking instant without repeated HTTP range requests.
  async function preloadClip(url) {
    if (destroyed || !url || blobUrls.has(url) || loading.has(url) || failedUrls.has(url)) return;
    loading.add(url);
    try {
      const response = await fetch(url);
      if (!response.ok) {
        failedUrls.add(url);
        return;
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (destroyed) {
        URL.revokeObjectURL(objectUrl);
        return;
      }
      blobUrls.set(url, objectUrl);
      schedule();
    } catch {
      failedUrls.add(url);
    } finally {
      loading.delete(url);
    }
  }

  function ensureVideo(chapter, url, localProgress) {
    let video = videos.get(chapter.id);
    if (!video) {
      video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;";
      if (chapter.poster) video.poster = chapter.poster;
      video.addEventListener("loadedmetadata", () => {
        if (!destroyed && state.chapterId === chapter.id) seekVideo(video, state.localProgress);
      });
      mediaLayer.append(video);
      videos.set(chapter.id, video);
    }
    const blobUrl = blobUrls.get(url);
    if (blobUrl && video.src !== blobUrl) {
      video.dataset.rawSrc = url;
      video.src = blobUrl;
      video.load();
    }
    seekVideo(video, localProgress);
    return video;
  }

  function updateBeats(activeId) {
    for (const node of container.querySelectorAll("[data-chapter]")) {
      const active = node.dataset.chapter === activeId;
      node.dataset.active = active ? "true" : "false";
      if (active) node.setAttribute("aria-current", "step");
      else node.removeAttribute("aria-current");
    }
  }

  function renderFrame(mapped) {
    if (destroyed) return;
    const isMobile = mobileQuery.matches;
    const reducedMotion = reducedQuery.matches;
    const effectiveMode = reducedMotion ? "storyboard" : mode;
    const activeSource = selectChapterSource(mapped.chapter, isMobile);

    for (const video of videos.values()) video.style.display = "none";
    imgEl.style.display = "none";
    canvasEl.style.display = "none";

    if (effectiveMode === "video" && activeSource && /\.(mp4|webm)(\?|#|$)/i.test(activeSource)) {
      preloadClip(activeSource);
      const next = chapters[mapped.index + 1];
      if (next) preloadClip(selectChapterSource(next, isMobile));
      // Keep the poster visible until the blob is ready so we never double-fetch raw URLs.
      if (blobUrls.has(activeSource)) {
        const video = ensureVideo(mapped.chapter, activeSource, mapped.localProgress);
        video.style.display = "block";
      } else if (mapped.chapter.poster) {
        if (imgEl.getAttribute("src") !== mapped.chapter.poster) imgEl.src = mapped.chapter.poster;
        imgEl.style.display = "block";
      }
    } else if (typeof mapped.chapter.render === "function" && !reducedMotion) {
      canvasEl.style.display = "block";
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        canvasEl.width = Math.round(rect.width);
        canvasEl.height = Math.round(rect.height);
      }
      const ctx = canvasEl.getContext("2d");
      if (ctx) mapped.chapter.render(ctx, mapped.localProgress, mapped.chapter);
    } else if (mapped.chapter.poster) {
      if (imgEl.getAttribute("src") !== mapped.chapter.poster) imgEl.src = mapped.chapter.poster;
      imgEl.style.display = "block";
    }

    updateBeats(mapped.chapter.id);
    state = {
      index: mapped.index,
      chapterId: mapped.chapter.id,
      localProgress: mapped.localProgress,
      globalProgress: mapped.globalProgress,
      isMobile,
      reducedMotion,
      effectiveMode,
      activeSource,
    };

    if (mapped.index !== lastIndex) {
      lastIndex = mapped.index;
      if (typeof onChapterChange === "function") onChapterChange(state);
    }
    if (typeof onProgress === "function") onProgress(state);
  }

  function readScrollProgress() {
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    return scrollable > 0 ? clamp01(window.scrollY / scrollable) : 0;
  }

  function update() {
    renderFrame(mapScrollToChapter(readScrollProgress(), chapters));
  }

  function schedule() {
    if (destroyed || rafId) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      update();
    });
  }

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  reducedQuery.addEventListener("change", schedule);
  mobileQuery.addEventListener("change", schedule);
  update();

  function destroy() {
    destroyed = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    reducedQuery.removeEventListener("change", schedule);
    mobileQuery.removeEventListener("change", schedule);
    for (const url of blobUrls.values()) URL.revokeObjectURL(url);
    blobUrls.clear();
    for (const video of videos.values()) video.remove();
    videos.clear();
    imgEl.remove();
    canvasEl.remove();
    if (ownsMediaLayer) mediaLayer.remove();
    for (const node of container.querySelectorAll("[data-chapter]")) {
      delete node.dataset.active;
      node.removeAttribute("aria-current");
    }
  }

  return { update, destroy, getState: () => ({ ...state }) };
}
