import { useCallback, useRef, useState, type MutableRefObject } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { BoardLayout, ClientToServerMessage } from "../../../src/shared/types.js";
import {
  DEFAULT_ANNOTATE_COLOR,
  describeAnnotations,
  selectElementsForAnnotationExport,
  type AnnotateTool,
} from "../annotate.js";
import { exportScenePng } from "../canvasUtils.js";
import { isClaude } from "../scene.js";

export interface UseAnnotateModeOptions {
  api: ExcalidrawImperativeAPI | null;
  layoutRef: MutableRefObject<BoardLayout | null>;
  blocked: boolean;
  hasActiveRec: () => boolean;
  cancelActiveRec: () => void;
  cutIn: () => void;
  dismissStart: () => void;
  userSaid: (text: string, source?: "voice" | "typed") => void;
  send: (msg: ClientToServerMessage) => void;
}

export function useAnnotateMode(opts: UseAnnotateModeOptions) {
  const { api, layoutRef, blocked, hasActiveRec, cancelActiveRec, cutIn, dismissStart, userSaid, send } = opts;

  const [annotating, setAnnotating] = useState(false);
  const [annotateTool, setAnnotateTool] = useState<AnnotateTool>("freedraw");
  const [annotateColor, setAnnotateColor] = useState<string>(DEFAULT_ANNOTATE_COLOR);
  const [annotatePrompt, setAnnotatePrompt] = useState("");
  const [annotateCount, setAnnotateCount] = useState(0);
  const [annotateSubmitting, setAnnotateSubmitting] = useState(false);
  const [hasSubmittedAnnotations, setHasSubmittedAnnotations] = useState(false);

  const annotatingRef = useRef(false);
  annotatingRef.current = annotating;
  const annotatePromptRef = useRef("");
  annotatePromptRef.current = annotatePrompt;
  const annotateCountRef = useRef(0);
  annotateCountRef.current = annotateCount;
  const annotatePromptBaseRef = useRef("");
  const annotateBaselineIdsRef = useRef<Set<string>>(new Set());
  const submittedAnnotationIdsRef = useRef<Set<string>>(new Set());
  const preAnnotateRef = useRef<{
    activeTool: AppState["activeTool"];
    currentItemStrokeColor: AppState["currentItemStrokeColor"];
    currentItemStrokeWidth: AppState["currentItemStrokeWidth"];
    currentItemStrokeStyle: AppState["currentItemStrokeStyle"];
    currentItemOpacity: AppState["currentItemOpacity"];
    currentItemRoughness: AppState["currentItemRoughness"];
  } | null>(null);
  const annotateInputRef = useRef<HTMLInputElement | null>(null);

  const clearSubmittedAnnotations = useCallback((): void => {
    const ids = submittedAnnotationIdsRef.current;
    if (ids.size === 0 || !api) return;
    const kept = api.getSceneElementsIncludingDeleted().filter((e) => !ids.has(e.id));
    ids.clear();
    api.updateScene({ elements: kept, captureUpdate: CaptureUpdateAction.NEVER });
    setHasSubmittedAnnotations(false);
  }, [api]);

  const countActiveAnnotations = (elements: readonly ExcalidrawElement[]): number =>
    elements.filter((e) => !e.isDeleted && !isClaude(e) && !annotateBaselineIdsRef.current.has(e.id)).length;

  const getActiveAnnotationElements = (): ExcalidrawElement[] => {
    if (!api) return [];
    return api.getSceneElements().filter(
      (e) => !e.isDeleted && !isClaude(e) && !annotateBaselineIdsRef.current.has(e.id),
    );
  };

  const restorePreAnnotateState = (): void => {
    if (api && preAnnotateRef.current) {
      const prev = preAnnotateRef.current;
      api.updateScene({
        appState: {
          currentItemStrokeColor: prev.currentItemStrokeColor,
          currentItemStrokeWidth: prev.currentItemStrokeWidth,
          currentItemStrokeStyle: prev.currentItemStrokeStyle,
          currentItemOpacity: prev.currentItemOpacity,
          currentItemRoughness: prev.currentItemRoughness,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      if (prev.activeTool.type !== "custom" && prev.activeTool.type !== "image") {
        api.setActiveTool({ type: prev.activeTool.type, locked: prev.activeTool.locked });
      } else {
        api.setActiveTool({ type: "selection" });
      }
    }
    preAnnotateRef.current = null;
    annotatingRef.current = false;
    setAnnotating(false);
  };

  const enterAnnotateMode = (): void => {
    if (!api || annotatingRef.current || blocked) return;
    cutIn();
    dismissStart();
    clearSubmittedAnnotations();
    const s = api.getAppState();
    preAnnotateRef.current = {
      activeTool: s.activeTool,
      currentItemStrokeColor: s.currentItemStrokeColor,
      currentItemStrokeWidth: s.currentItemStrokeWidth,
      currentItemStrokeStyle: s.currentItemStrokeStyle,
      currentItemOpacity: s.currentItemOpacity,
      currentItemRoughness: s.currentItemRoughness,
    };
    annotateBaselineIdsRef.current = new Set(
      api.getSceneElements().filter((e) => !e.isDeleted).map((e) => e.id),
    );
    api.updateScene({
      appState: {
        currentItemStrokeColor: annotateColor,
        currentItemStrokeWidth: 2,
        currentItemStrokeStyle: "solid",
        currentItemOpacity: 100,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.setActiveTool({ type: "freedraw", locked: true });
    annotatingRef.current = true;
    setAnnotating(true);
    setAnnotateTool("freedraw");
    setAnnotateCount(0);
    setAnnotatePrompt("");
  };

  const applyAnnotateTool = (tool: AnnotateTool): void => {
    setAnnotateTool(tool);
    if (!api) return;
    api.setActiveTool({ type: tool, locked: tool !== "text" });
  };

  const applyAnnotateColor = (hex: string): void => {
    setAnnotateColor(hex);
    if (!api) return;
    api.updateScene({
      appState: { currentItemStrokeColor: hex },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };

  const clearActiveAnnotations = (): void => {
    if (!api) return;
    const kept = api.getSceneElementsIncludingDeleted().filter(
      (e) => isClaude(e) || annotateBaselineIdsRef.current.has(e.id),
    );
    api.updateScene({ elements: kept, captureUpdate: CaptureUpdateAction.NEVER });
    setAnnotateCount(0);
  };

  const cancelAnnotate = (): void => {
    if (hasActiveRec()) cancelActiveRec();
    clearActiveAnnotations();
    setAnnotatePrompt("");
    restorePreAnnotateState();
  };

  const submitAnnotate = async (): Promise<void> => {
    if (!api || annotateSubmitting) return;
    if (hasActiveRec()) cancelActiveRec();
    const annEls = getActiveAnnotationElements();
    const prompt = annotatePrompt.trim();
    if (annEls.length === 0 && !prompt) {
      cancelAnnotate();
      return;
    }
    if (annEls.length === 0 && prompt) {
      restorePreAnnotateState();
      setAnnotatePrompt("");
      userSaid(prompt, "typed");
      return;
    }

    setAnnotateSubmitting(true);
    const allEls = api.getSceneElements();
    const summary = describeAnnotations(allEls, annEls, layoutRef.current);
    const exportEls = selectElementsForAnnotationExport(allEls, annEls, layoutRef.current);
    const png = await exportScenePng(api, exportEls, { maxWidthOrHeight: 1600 });

    const annIds = new Set(annEls.map((e) => e.id));
    submittedAnnotationIdsRef.current = annIds;
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((e) =>
        annIds.has(e.id) ? { ...e, opacity: 50, locked: true } : e,
      ),
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    setHasSubmittedAnnotations(true);
    restorePreAnnotateState();
    setAnnotatePrompt("");
    setAnnotateCount(0);
    setAnnotateSubmitting(false);

    send({
      type: "user_annotation",
      ...(prompt ? { prompt } : {}),
      summary: summary.items,
      targets: summary.targets,
      drawingIds: summary.drawingIds,
      png,
    });
  };

  return {
    annotating,
    annotateTool,
    annotateColor,
    annotatePrompt,
    setAnnotatePrompt,
    annotateCount,
    setAnnotateCount,
    annotateSubmitting,
    hasSubmittedAnnotations,
    annotatingRef,
    annotatePromptRef,
    annotateCountRef,
    annotatePromptBaseRef,
    annotateBaselineIdsRef,
    submittedAnnotationIdsRef,
    annotateInputRef,
    clearSubmittedAnnotations,
    countActiveAnnotations,
    enterAnnotateMode,
    applyAnnotateTool,
    applyAnnotateColor,
    clearActiveAnnotations,
    cancelAnnotate,
    submitAnnotate,
  };
}
