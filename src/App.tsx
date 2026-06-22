import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createMarkdownPreviewComponents } from "./markdownPreviewComponents";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type WordFrequency = {
  word: string;
  count: number;
};

type PhraseFrequency = {
  phrase: string;
  count: number;
  size: 2 | 3;
};

type TextAnalysis = {
  words: WordFrequency[];
  phrases: PhraseFrequency[];
  totalWordCount: number;
};

type DashboardView = "analysis" | "file";
type FileViewMode = "source" | "preview" | "split";
type PhraseFilter = "all" | 2 | 3;

type AppPreferences = {
  dashboardView: DashboardView;
  fileViewMode: FileViewMode;
  darkMode: boolean;
  minWordLength: number;
  phraseFilter: PhraseFilter;
  mdDefaultPreview: boolean;
  fileFontSize: number;
};

const STORAGE_KEY = "text-reader-stop-words";
const PREFS_KEY = "text-reader-preferences";

const DEFAULT_STOP_WORDS = [
  "은", "는", "이", "가", "을", "를", "에", "에서", "의", "와", "과", "도", "로", "으로",
  "부터", "까지", "만", "보다", "에게", "합니다", "수", "것", "그리고", "하지만", "또", "또한",
  "등", "및", "또는", "그래서", "그러나", "대한", "위해", "통해", "대해", "같은",
  "the", "a", "an", "and", "or", "to", "of", "in", "is", "for", "on", "at", "by", "with",
  "from", "as", "it", "this", "that", "are", "was", "were", "have", "has", "had", "not", "but", "also",
];

const COLORS = [
  "#2563eb", "#16a34a", "#f97316", "#9333ea", "#dc2626", "#0891b2", "#ca8a04", "#4f46e5", "#be185d", "#0f766e",
];

const MAX_DISPLAY_LIMIT = 20;
const DEFAULT_PREFS: AppPreferences = {
  dashboardView: "analysis",
  fileViewMode: "source",
  darkMode: false,
  minWordLength: 1,
  phraseFilter: "all",
  mdDefaultPreview: true,
  fileFontSize: 16,
};

function loadStopWords() {
  const stored = globalThis.localStorage.getItem(STORAGE_KEY);
  if (!stored) return DEFAULT_STOP_WORDS;

  try {
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : DEFAULT_STOP_WORDS;
  } catch {
    return DEFAULT_STOP_WORDS;
  }
}

function loadPreferences(): AppPreferences {
  const stored = globalThis.localStorage.getItem(PREFS_KEY);
  if (!stored) return DEFAULT_PREFS;

  try {
    const parsed = JSON.parse(stored) as Partial<AppPreferences>;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      minWordLength: [1, 2, 3].includes(parsed.minWordLength ?? 1) ? (parsed.minWordLength as number) : 1,
      fileFontSize: [14, 16, 18, 20].includes(parsed.fileFontSize ?? 16) ? (parsed.fileFontSize as number) : 16,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function normalizeWord(word: string) {
  return word.trim().toLowerCase();
}

function isMarkdownFile(fileName: string) {
  return fileName.toLowerCase().endsWith(".md");
}

function sortByFrequencyThenName<T extends { count: number }>(items: T[], getName: (item: T) => string) {
  return items.sort((a, b) => b.count - a.count || getName(a).localeCompare(getName(b)));
}

function tokenizeText(text: string, stopWords: string[], minWordLength: number) {
  const stopWordSet = new Set(stopWords.map(normalizeWord));
  return text
    .toLowerCase()
    .replace(/[`*_~>#\-[\](){}|.!?,:;"'\\/]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .map(normalizeWord)
    .filter((word) => word.length >= minWordLength && !stopWordSet.has(word));
}

function buildPhraseFrequencies(words: string[], phraseSize: 2 | 3) {
  const frequencyMap = new Map<string, number>();

  for (let index = 0; index <= words.length - phraseSize; index += 1) {
    const phrase = words.slice(index, index + phraseSize).join(" ");
    frequencyMap.set(phrase, (frequencyMap.get(phrase) ?? 0) + 1);
  }

  return sortByFrequencyThenName(
    Array.from(frequencyMap.entries())
      .map(([phrase, count]) => ({ phrase, count, size: phraseSize }))
      .filter((item) => item.count > 1),
    (item) => item.phrase,
  );
}

function analyzeText(text: string, stopWords: string[], minWordLength: number): TextAnalysis {
  const words = tokenizeText(text, stopWords, minWordLength);
  const frequencyMap = words.reduce<Map<string, number>>((map, word) => {
    map.set(word, (map.get(word) ?? 0) + 1);
    return map;
  }, new Map());

  const wordFrequencies = sortByFrequencyThenName(
    Array.from(frequencyMap.entries()).map(([word, count]) => ({ word, count })),
    (item) => item.word,
  );

  return {
    words: wordFrequencies,
    phrases: [...buildPhraseFrequencies(words, 2), ...buildPhraseFrequencies(words, 3)].slice(0, 50),
    totalWordCount: words.length,
  };
}

function App() {
  const initialPrefs = loadPreferences();
  const importInputRef = useRef<HTMLInputElement>(null);
  const copyToastTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  const [stopWordsList, setStopWordsList] = useState<string[]>(loadStopWords);
  const [rawAnalyzedData, setRawAnalyzedData] = useState<WordFrequency[]>([]);
  const [rawPhraseData, setRawPhraseData] = useState<PhraseFrequency[]>([]);
  const [totalWordCount, setTotalWordCount] = useState(0);
  const [displayLimit, setDisplayLimit] = useState(10);
  const [newStopWord, setNewStopWord] = useState("");
  const [dictionarySearch, setDictionarySearch] = useState("");
  const [editingWord, setEditingWord] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [message, setMessage] = useState("분석할 .md 또는 .txt 파일을 업로드하세요.");
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [showDictionary, setShowDictionary] = useState(false);
  const [needsReanalysis, setNeedsReanalysis] = useState(false);
  const [dashboardView, setDashboardView] = useState<DashboardView>(initialPrefs.dashboardView);
  const [fileViewMode, setFileViewMode] = useState<FileViewMode>(initialPrefs.fileViewMode);
  const [darkMode, setDarkMode] = useState(initialPrefs.darkMode);
  const [minWordLength, setMinWordLength] = useState(initialPrefs.minWordLength);
  const [phraseFilter, setPhraseFilter] = useState<PhraseFilter>(initialPrefs.phraseFilter);
  const [mdDefaultPreview, setMdDefaultPreview] = useState(initialPrefs.mdDefaultPreview);
  const [fileFontSize, setFileFontSize] = useState(initialPrefs.fileFontSize);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const isMarkdown = isMarkdownFile(fileName);

  useEffect(() => {
    return () => {
      if (copyToastTimerRef.current !== null) {
        globalThis.clearTimeout(copyToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(stopWordsList));
  }, [stopWordsList]);

  useEffect(() => {
    const prefs: AppPreferences = {
      dashboardView,
      fileViewMode,
      darkMode,
      minWordLength,
      phraseFilter,
      mdDefaultPreview,
      fileFontSize,
    };
    globalThis.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    document.documentElement.classList.toggle("dark-mode", darkMode);
  }, [dashboardView, fileViewMode, darkMode, minWordLength, phraseFilter, mdDefaultPreview, fileFontSize]);

  const maxRank = Math.max(rawAnalyzedData.length, 1);
  const maxDisplayLimit = Math.min(maxRank, MAX_DISPLAY_LIMIT);
  const safeDisplayLimit = Math.min(displayLimit, maxDisplayLimit);

  const chartData = useMemo(() => {
    return rawAnalyzedData.slice(0, safeDisplayLimit).map((item, index) => ({
      ...item,
      fill: COLORS[index % COLORS.length],
    }));
  }, [rawAnalyzedData, safeDisplayLimit]);

  const filteredPhraseData = useMemo(() => {
    if (phraseFilter === "all") return rawPhraseData;
    return rawPhraseData.filter((item) => item.size === phraseFilter);
  }, [rawPhraseData, phraseFilter]);

  const phraseTableData = useMemo(() => filteredPhraseData.slice(0, 20), [filteredPhraseData]);

  const wordTableData = useMemo(() => {
    return rawAnalyzedData.slice(0, safeDisplayLimit).map((item) => ({
      ...item,
      rank: rawAnalyzedData.findIndex((word) => word.word === item.word) + 1,
      ratio: totalWordCount > 0 ? (item.count / totalWordCount) * 100 : 0,
    }));
  }, [rawAnalyzedData, totalWordCount, safeDisplayLimit]);

  const filteredStopWords = useMemo(() => {
    const query = normalizeWord(dictionarySearch);
    if (!query) return stopWordsList;
    return stopWordsList.filter((word) => word.includes(query));
  }, [stopWordsList, dictionarySearch]);

  const analysisSummary = useMemo(() => {
    const topPhrase = filteredPhraseData[0] ?? rawPhraseData[0];
    return {
      totalWords: totalWordCount,
      uniqueWords: rawAnalyzedData.length,
      charCount: fileContent.length,
      topWord: rawAnalyzedData[0],
      topPhrase,
    };
  }, [totalWordCount, rawAnalyzedData, fileContent.length, filteredPhraseData, rawPhraseData]);

  const totalSelectedCount = useMemo(() => {
    return chartData.reduce((sum, item) => sum + item.count, 0);
  }, [chartData]);

  function applyAnalysisResult(analyzedData: TextAnalysis, name: string, successMessage?: string) {
    setRawAnalyzedData(analyzedData.words);
    setRawPhraseData(analyzedData.phrases);
    setTotalWordCount(analyzedData.totalWordCount);
    setDisplayLimit(Math.min(10, Math.max(analyzedData.words.length, 1), MAX_DISPLAY_LIMIT));
    setNeedsReanalysis(false);
    setMessage(
      successMessage ??
        (analyzedData.words.length > 0
          ? `${name} 분석 완료: ${analyzedData.words.length.toLocaleString()}개의 고유 단어를 찾았습니다.`
          : `${name}에서 집계할 단어를 찾지 못했습니다. 최소 글자 수 필터나 제외 단어 사전을 확인해 보세요.`),
    );
  }

  function runAnalysis(text: string, name: string, successMessage?: string) {
    const analyzedData = analyzeText(text, stopWordsList, minWordLength);
    applyAnalysisResult(analyzedData, name, successMessage);
  }

  function reanalyzeCurrentFile() {
    if (!fileContent.trim()) {
      setMessage("재분석할 파일 내용이 없습니다. 파일을 다시 업로드해 주세요.");
      return;
    }

    runAnalysis(fileContent, fileName || "현재 파일", "재분석이 완료되었습니다.");
  }

  function markDictionaryChanged(nextMessage: string) {
    setNeedsReanalysis(Boolean(fileContent.trim()));
    setMessage(nextMessage);
  }

  function excludeWord(word: string) {
    const normalized = normalizeWord(word);
    if (!normalized) return;

    if (stopWordsList.map(normalizeWord).includes(normalized)) {
      setMessage(`'${normalized}'은 이미 제외 단어 사전에 있습니다.`);
      return;
    }

    setStopWordsList((current) => [...current, normalized].sort((a, b) => a.localeCompare(b)));
    markDictionaryChanged(`'${normalized}'을 제외 단어로 추가했습니다. 재분석 버튼을 눌러 반영하세요.`);
  }

  function addStopWord() {
    const word = normalizeWord(newStopWord);
    if (!word) return;

    if (stopWordsList.map(normalizeWord).includes(word)) {
      setMessage(`'${word}'은 이미 제외 단어 사전에 있습니다.`);
      setNewStopWord("");
      return;
    }

    setStopWordsList((current) => [...current, word].sort((a, b) => a.localeCompare(b)));
    setNewStopWord("");
    markDictionaryChanged(`'${word}'을 제외 단어로 추가했습니다. 재분석 버튼을 눌러 반영하세요.`);
  }

  function updateStopWord(originalWord: string) {
    const nextWord = normalizeWord(editingValue);
    if (!nextWord) return;

    setStopWordsList((current) =>
      current
        .map((word) => (word === originalWord ? nextWord : word))
        .filter((word, index, words) => words.indexOf(word) === index)
        .sort((a, b) => a.localeCompare(b)),
    );
    setEditingWord(null);
    setEditingValue("");
    markDictionaryChanged(`'${originalWord}'을 '${nextWord}'로 수정했습니다. 재분석 버튼을 눌러 반영하세요.`);
  }

  function deleteStopWord(wordToDelete: string) {
    setStopWordsList((current) => current.filter((word) => word !== wordToDelete));
    markDictionaryChanged(`'${wordToDelete}'을 제외 단어 사전에서 삭제했습니다.`);
  }

  function resetStopWords() {
    setStopWordsList(DEFAULT_STOP_WORDS);
    setEditingWord(null);
    setEditingValue("");
    markDictionaryChanged("제외 단어 사전을 기본값으로 되돌렸습니다. 재분석 버튼을 눌러 반영하세요.");
  }

  function exportDictionary() {
    const blob = new Blob([JSON.stringify(stopWordsList, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "stop-words.json";
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage("제외 단어 사전을 JSON 파일로 내보냈습니다.");
  }

  function importDictionaryFromText(text: string) {
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) {
        throw new Error("invalid format");
      }

      const imported = parsed.map(normalizeWord).filter(Boolean);
      setStopWordsList([...new Set(imported)].sort((a, b) => a.localeCompare(b)));
      markDictionaryChanged("제외 단어 사전을 가져왔습니다. 재분석 버튼을 눌러 반영하세요.");
    } catch {
      setMessage("사전 가져오기에 실패했습니다. JSON 배열 형식인지 확인해 주세요.");
    }
  }

  function handleDictionaryImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      importDictionaryFromText(typeof reader.result === "string" ? reader.result : "");
    };
    reader.readAsText(file);
    event.target.value = "";
  }

  async function copyFileContent() {
    if (!fileContent) return;

    try {
      await navigator.clipboard.writeText(fileContent);
      setMessage("원문을 클립보드에 복사했습니다.");
    } catch {
      setMessage("복사에 실패했습니다. 브라우저 권한을 확인해 주세요.");
    }
  }

  const copyMarkdownText = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyToast("복사됨");
      if (copyToastTimerRef.current !== null) {
        globalThis.clearTimeout(copyToastTimerRef.current);
      }
      copyToastTimerRef.current = globalThis.setTimeout(() => setCopyToast(null), 1800);
    } catch {
      setMessage("복사에 실패했습니다. 브라우저 권한을 확인해 주세요.");
    }
  }, []);

  const markdownPreviewComponents = useMemo(
    () => createMarkdownPreviewComponents(copyMarkdownText),
    [copyMarkdownText],
  );

  function handleMinWordLengthChange(value: number) {
    setMinWordLength(value);
    if (fileContent.trim()) {
      runAnalysis(fileContent, fileName || "현재 파일", "최소 글자 수 필터를 적용해 재분석했습니다.");
    }
  }

  function openFileView() {
    setDashboardView("file");
    if (isMarkdown && mdDefaultPreview) {
      setFileViewMode("preview");
    }
  }

  function processFile(file: File | undefined) {
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const isSupportedFile =
      lowerName.endsWith(".md") ||
      lowerName.endsWith(".txt") ||
      file.type === "text/markdown" ||
      file.type === "text/plain";

    if (!isSupportedFile) {
      setMessage(
        `'${file.name}'은(는) 지원하지 않는 형식입니다. 텍스트가 포함된 .md 또는 .txt 파일만 업로드할 수 있습니다.`,
      );
      return;
    }

    setIsProcessingFile(true);
    const reader = new FileReader();
    reader.onload = () => {
      setIsProcessingFile(false);
      const text = typeof reader.result === "string" ? reader.result : "";

      if (!text.trim()) {
        setMessage(
          `'${file.name}' 파일이 비어 있습니다. 내용이 있는 .md 또는 .txt 파일을 업로드해 주세요.`,
        );
        return;
      }

      setFileContent(text);
      setFileName(file.name);
      setDashboardView("analysis");
      setFileViewMode(isMarkdownFile(file.name) && mdDefaultPreview ? "preview" : "source");
      runAnalysis(text, file.name);
    };
    reader.onerror = () => {
      setIsProcessingFile(false);
      setMessage(`'${file.name}' 파일을 읽지 못했습니다. 파일이 손상되었거나 접근 권한을 확인해 주세요.`);
    };
    reader.readAsText(file);
  }

  function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    processFile(event.target.files?.[0]);
    event.target.value = "";
  }

  function handleDrop(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
    processFile(event.dataTransfer.files[0]);
  }

  function renderMarkdownPreview(className: string) {
    return (
      <article className={`file-view-content markdown-preview ${className}`} style={{ fontSize: `${fileFontSize}px` }}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownPreviewComponents}>
          {fileContent}
        </ReactMarkdown>
      </article>
    );
  }

  return (
    <main className={`app-shell ${darkMode ? "dark-mode" : ""}`}>
      {copyToast ? <div className="copy-toast">{copyToast}</div> : null}
      <header className="hero">
        <label
          className={`upload-card ${isDragging ? "is-dragging" : ""}`}
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            setIsDragging(false);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
        >
          <span>{isDragging ? "여기에 파일 놓기" : isProcessingFile ? "파일 읽는 중..." : "파일 업로드"}</span>
          <small>클릭하거나 .md/.txt 파일을 드래그앤드롭</small>
          <input type="file" accept=".md,.txt,text/markdown,text/plain" onChange={handleFileUpload} />
        </label>
      </header>

      <section className="status-card">
        <strong>{fileName || "파일 미선택"}</strong>
        <span>{message}</span>
      </section>

      {needsReanalysis && fileContent ? (
        <section className="reanalyze-banner">
          <span>제외 단어 사전이 변경되었습니다. 현재 분석 결과에는 반영되지 않았습니다.</span>
          <button type="button" onClick={reanalyzeCurrentFile}>
            재분석
          </button>
        </section>
      ) : null}

      <div className="layout-toolbar">
        <div className="toolbar-group">
          <label className="toolbar-toggle">
            <input type="checkbox" checked={darkMode} onChange={(event) => setDarkMode(event.target.checked)} />
            다크 모드
          </label>
          <label className="toolbar-toggle">
            <input
              type="checkbox"
              checked={mdDefaultPreview}
              onChange={(event) => setMdDefaultPreview(event.target.checked)}
            />
            .md 미리보기 기본
          </label>
        </div>
        <button
          type="button"
          className="ghost-button dictionary-toggle"
          onClick={() => setShowDictionary((open) => !open)}
        >
          {showDictionary ? "제외 단어 사전 숨기기" : "제외 단어 사전 보기"}
        </button>
      </div>

      <div className={`layout-grid ${dashboardView === "file" || !showDictionary ? "layout-grid--full" : ""}`}>
        <section className="panel dashboard-panel">
          <div className="panel-heading">
            <div>
              <h2>{dashboardView === "analysis" ? "분석 결과" : "파일 보기"}</h2>
            </div>
            {dashboardView === "analysis" ? (
              <span className="pill">총 {rawAnalyzedData.length.toLocaleString()}개 단어</span>
            ) : (
              <span className="pill">{fileContent.length.toLocaleString()}자</span>
            )}
          </div>

          <div className="view-tabs">
            <button
              type="button"
              className={dashboardView === "analysis" ? "view-tab is-active" : "view-tab"}
              onClick={() => setDashboardView("analysis")}
            >
              분석 결과
            </button>
            <button
              type="button"
              className={dashboardView === "file" ? "view-tab is-active" : "view-tab"}
              disabled={!fileContent}
              onClick={openFileView}
            >
              파일 보기
            </button>
          </div>

          {dashboardView === "analysis" ? (
            <>
              {rawAnalyzedData.length > 0 || fileContent ? (
                <section className="summary-grid">
                  <article className="summary-card">
                    <span>총 단어 수</span>
                    <strong>{analysisSummary.totalWords.toLocaleString()}</strong>
                  </article>
                  <article className="summary-card">
                    <span>고유 단어 수</span>
                    <strong>{analysisSummary.uniqueWords.toLocaleString()}</strong>
                  </article>
                  <article className="summary-card">
                    <span>글자 수</span>
                    <strong>{analysisSummary.charCount.toLocaleString()}</strong>
                  </article>
                  <article className="summary-card">
                    <span>1위 단어</span>
                    <strong>{analysisSummary.topWord ? `${analysisSummary.topWord.word} (${analysisSummary.topWord.count})` : "-"}</strong>
                  </article>
                  <article className="summary-card">
                    <span>1위 어구</span>
                    <strong>
                      {analysisSummary.topPhrase
                        ? `${analysisSummary.topPhrase.phrase} (${analysisSummary.topPhrase.count})`
                        : "-"}
                    </strong>
                  </article>
                </section>
              ) : null}

              <div className="filter-panel">
                <div>
                  <label htmlFor="display-limit">표시 개수: 상위 {safeDisplayLimit}개</label>
                  <input
                    id="display-limit"
                    type="range"
                    min="1"
                    max={maxDisplayLimit}
                    value={safeDisplayLimit}
                    disabled={rawAnalyzedData.length === 0}
                    onChange={(event) => setDisplayLimit(Number(event.target.value))}
                  />
                </div>
                <div>
                  <label htmlFor="min-word-length">최소 글자 수</label>
                  <select
                    id="min-word-length"
                    value={minWordLength}
                    onChange={(event) => handleMinWordLengthChange(Number(event.target.value))}
                  >
                    <option value="1">1글자 이상</option>
                    <option value="2">2글자 이상</option>
                    <option value="3">3글자 이상</option>
                  </select>
                </div>
                <p>
                  현재 표시: 1위 ~ {safeDisplayLimit}위, 선택 단어 총 출현수 {totalSelectedCount.toLocaleString()}회
                </p>
              </div>

              {rawAnalyzedData.length > 0 ? (
                <>
                  <section className="table-panel">
                    <div className="table-heading">
                      <h3>단어 빈도 표</h3>
                      <span>행 클릭 시 제외 단어 추가</span>
                    </div>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>순위</th>
                            <th>단어</th>
                            <th>횟수</th>
                            <th>비율</th>
                          </tr>
                        </thead>
                        <tbody>
                          {wordTableData.map((item) => (
                            <tr key={item.word} onClick={() => excludeWord(item.word)} title="클릭하여 제외 단어 추가">
                              <td>{item.rank}</td>
                              <td>{item.word}</td>
                              <td>{item.count.toLocaleString()}</td>
                              <td>{item.ratio.toFixed(1)}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="table-panel">
                    <div className="table-heading">
                      <h3>자주 나온 어구</h3>
                      <div className="phrase-filter">
                        <button
                          type="button"
                          className={phraseFilter === "all" ? "view-tab is-active" : "view-tab"}
                          onClick={() => setPhraseFilter("all")}
                        >
                          전체
                        </button>
                        <button
                          type="button"
                          className={phraseFilter === 2 ? "view-tab is-active" : "view-tab"}
                          onClick={() => setPhraseFilter(2)}
                        >
                          2단어
                        </button>
                        <button
                          type="button"
                          className={phraseFilter === 3 ? "view-tab is-active" : "view-tab"}
                          onClick={() => setPhraseFilter(3)}
                        >
                          3단어
                        </button>
                      </div>
                    </div>
                    {phraseTableData.length > 0 ? (
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>순위</th>
                              <th>어구</th>
                              <th>구분</th>
                              <th>횟수</th>
                              <th>비율</th>
                            </tr>
                          </thead>
                          <tbody>
                            {phraseTableData.map((item, index) => (
                              <tr key={`${item.size}-${item.phrase}`}>
                                <td>{index + 1}</td>
                                <td>{item.phrase}</td>
                                <td>{item.size}단어</td>
                                <td>{item.count.toLocaleString()}</td>
                                <td>
                                  {totalWordCount > 0 ? ((item.count / totalWordCount) * 100).toFixed(1) : "0.0"}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="phrase-empty">조건에 맞는 반복 어구가 없습니다.</p>
                    )}
                  </section>

                  <div className="charts-grid">
                    <div className="chart-card">
                      <div className="table-heading">
                        <h3>막대 그래프</h3>
                        <span>막대 클릭 시 제외 단어 추가</span>
                      </div>
                      <ResponsiveContainer width="100%" height={420}>
                        <BarChart data={chartData} margin={{ top: 16, right: 24, left: 8, bottom: 56 }}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="word" angle={-35} textAnchor="end" interval={0} />
                          <YAxis allowDecimals={false} />
                          <Tooltip />
                          <Bar
                            dataKey="count"
                            name="출현수"
                            fill="#2563eb"
                            radius={[8, 8, 0, 0]}
                            cursor="pointer"
                            onClick={(data) => {
                              const payload = data as { word?: string };
                              if (payload.word) excludeWord(payload.word);
                            }}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              ) : (
                <div className="empty-state">
                  <h3>아직 분석 데이터가 없습니다.</h3>
                  <p>상단에서 `.md` 또는 `.txt` 파일을 업로드하면 단어 빈도와 어구 분석 결과가 표시됩니다.</p>
                </div>
              )}
            </>
          ) : (
            <section className="file-view-panel">
              <div className="file-view-meta">
                <strong>{fileName}</strong>
                <div className="file-view-tools">
                  <label>
                    글자 크기
                    <select value={fileFontSize} onChange={(event) => setFileFontSize(Number(event.target.value))}>
                      <option value="14">14px</option>
                      <option value="16">16px</option>
                      <option value="18">18px</option>
                      <option value="20">20px</option>
                    </select>
                  </label>
                  <button type="button" className="ghost-button" onClick={copyFileContent}>
                    원문 복사
                  </button>
                </div>
              </div>

              {isMarkdown ? (
                <div className="file-view-tabs">
                  <button
                    type="button"
                    className={fileViewMode === "source" ? "view-tab is-active" : "view-tab"}
                    onClick={() => setFileViewMode("source")}
                  >
                    원문
                  </button>
                  <button
                    type="button"
                    className={fileViewMode === "preview" ? "view-tab is-active" : "view-tab"}
                    onClick={() => setFileViewMode("preview")}
                  >
                    미리보기
                  </button>
                  <button
                    type="button"
                    className={fileViewMode === "split" ? "view-tab is-active" : "view-tab"}
                    onClick={() => setFileViewMode("split")}
                  >
                    분할
                  </button>
                </div>
              ) : null}

              {fileViewMode === "split" && isMarkdown ? (
                <div className="file-split-view">
                  <pre className="file-view-content" style={{ fontSize: `${fileFontSize}px` }}>
                    {fileContent}
                  </pre>
                  {renderMarkdownPreview("split-pane")}
                </div>
              ) : fileViewMode === "preview" && isMarkdown ? (
                renderMarkdownPreview("")
              ) : (
                <pre className="file-view-content" style={{ fontSize: `${fileFontSize}px` }}>
                  {fileContent}
                </pre>
              )}
            </section>
          )}
        </section>

        {showDictionary && dashboardView === "analysis" ? (
          <aside className="panel dictionary-panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Dictionary</p>
                <h2>제외 단어 사전</h2>
              </div>
              <span className="pill">{stopWordsList.length}개</span>
            </div>

            <div className="dictionary-form">
              <input
                type="text"
                value={newStopWord}
                placeholder="제외할 단어 입력"
                onChange={(event) => setNewStopWord(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addStopWord();
                }}
              />
              <button type="button" onClick={addStopWord}>
                추가
              </button>
            </div>

            <input
              type="text"
              className="dictionary-search"
              value={dictionarySearch}
              placeholder="사전 검색"
              onChange={(event) => setDictionarySearch(event.target.value)}
            />

            <div className="dictionary-actions">
              <button type="button" className="secondary-button" onClick={resetStopWords}>
                기본값 복원
              </button>
              <button type="button" className="ghost-button" onClick={exportDictionary}>
                내보내기
              </button>
              <button type="button" className="ghost-button" onClick={() => importInputRef.current?.click()}>
                가져오기
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json,.txt"
                hidden
                onChange={handleDictionaryImport}
              />
            </div>

            <ul className="word-list">
              {filteredStopWords.map((word) => (
                <li key={word}>
                  {editingWord === word ? (
                    <>
                      <input
                        type="text"
                        value={editingValue}
                        autoFocus
                        onChange={(event) => setEditingValue(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") updateStopWord(word);
                          if (event.key === "Escape") {
                            setEditingWord(null);
                            setEditingValue("");
                          }
                        }}
                      />
                      <button type="button" onClick={() => updateStopWord(word)}>
                        저장
                      </button>
                    </>
                  ) : (
                    <>
                      <span>{word}</span>
                      <div>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => {
                            setEditingWord(word);
                            setEditingValue(word);
                          }}
                        >
                          수정
                        </button>
                        <button type="button" className="danger-button" onClick={() => deleteStopWord(word)}>
                          삭제
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
      </div>
    </main>
  );
}

export default App;
