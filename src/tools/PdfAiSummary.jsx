import React, { useState, useRef } from 'react';
import * as pdfjs from 'pdfjs-dist';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Sparkles,
  Upload,
  FileText,
  Copy,
  Check,
  Download,
  Key,
  Loader2,
  Trash2,
  Languages,
  ListChecks,
  BookOpen,
  MessageSquare,
} from 'lucide-react';
import { downloadBlob as saveAs } from '../downloadManager';

const MODES = [
  {
    id: 'summary',
    label: 'สรุปประเด็นสำคัญ',
    icon: BookOpen,
    prompt:
      'สรุปเอกสารนี้เป็นภาษาไทยให้กระชับและเข้าใจง่าย แบ่งเป็น: 1) ภาพรวมสั้นๆ 2–3 บรรทัด 2) ประเด็นสำคัญเป็นข้อๆ 3) ข้อสรุปหรือข้อควรระวัง (ถ้ามี)',
  },
  {
    id: 'translate_th',
    label: 'แปลเป็นภาษาไทย',
    icon: Languages,
    prompt:
      'แปลเนื้อหาเอกสารนี้เป็นภาษาไทยที่อ่านเป็นธรรมชาติ ถูกต้องตามบริบทงานเอกสาร โดยคงหัวข้อ ลำดับข้อ และตัวเลขให้ครบถ้วน',
  },
  {
    id: 'translate_en',
    label: 'แปลเป็นภาษาอังกฤษ',
    icon: Languages,
    prompt:
      'Translate this document into clear, natural, professional English while preserving headings, bullet points, dates, and numbers.',
  },
  {
    id: 'actions',
    label: 'ถอด Action Items / ตัวเลข',
    icon: ListChecks,
    prompt:
      'วิเคราะห์เอกสารนี้แล้วดึงข้อมูลสำคัญออกมาเป็นตารางหรือหัวข้อภาษาไทย ได้แก่: 1) สิ่งที่ต้องทำ (Action Items) พร้อมผู้รับผิดชอบ/กำหนดส่ง 2) ตัวเลข เงิน จำนวน และวันที่สำคัญทั้งหมดที่ปรากฏในเอกสาร',
  },
  {
    id: 'custom',
    label: 'สั่งเอง (Custom)',
    icon: MessageSquare,
    prompt: '',
  },
];

const PdfAiSummary = ({ apiKey = '', onOpenApiKeySettings }) => {
  const [sourceName, setSourceName] = useState('');
  const [pageCount, setPageCount] = useState(0);
  const [extractedText, setExtractedText] = useState('');
  const [extracting, setExtracting] = useState(false);

  const [modeId, setModeId] = useState('summary');
  const [customPrompt, setCustomPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef(null);

  const handleFileLoad = async (file) => {
    if (!file) return;
    setErrorMsg('');
    setResult('');
    setSourceName(file.name);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        setExtractedText(String(ev.target.result || ''));
        setPageCount(0);
      };
      reader.readAsText(file, 'UTF-8');
      return;
    }

    setExtracting(true);
    try {
      const buf = await file.arrayBuffer();
      const pdf = await pdfjs.getDocument({ data: buf }).promise;
      setPageCount(pdf.numPages);

      const parts = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const pageStr = content.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
        if (pageStr) {
          parts.push(`--- หน้า ${i} ---\n${pageStr}`);
        }
      }

      const fullText = parts.join('\n\n');
      setExtractedText(fullText);
      if (!fullText.trim()) {
        setErrorMsg(
          'ไม่พบข้อความในไฟล์ PDF นี้ (อาจเป็นไฟล์สแกนที่เป็นรูปภาพ แนะนำให้ใช้เครื่องมือ "ดึงข้อความ OCR" หรือ "ทำ PDF ค้นหาได้" ก่อนครับ)'
        );
      }
    } catch (err) {
      setErrorMsg('อ่านไฟล์ PDF ไม่สำเร็จ: ' + err.message);
    } finally {
      setExtracting(false);
    }
  };

  const handleRunAi = async () => {
    if (!apiKey?.trim()) {
      onOpenApiKeySettings?.();
      return;
    }
    if (!extractedText.trim()) return;
    const modeObj = MODES.find((m) => m.id === modeId) || MODES[0];
    const instruction = modeId === 'custom' ? customPrompt.trim() : modeObj.prompt;
    if (!instruction) {
      setErrorMsg('กรุณาพิมพ์คำสั่งที่ต้องการให้ AI ช่วยทำ');
      return;
    }

    setRunning(true);
    setErrorMsg('');
    setResult('');
    try {
      const clipped = extractedText.slice(0, 60000);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey.trim()}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `${instruction}\n\n=== เนื้อหาเอกสาร ===\n${clipped}`,
                  },
                ],
              },
            ],
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || `HTTP ${res.status}`);
      }
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('\n') || '';
      if (!text.trim()) throw new Error('ไม่ได้รับผลลัพธ์จาก Gemini');
      setResult(text.trim());
    } catch (err) {
      setErrorMsg('ประมวลผลไม่สำเร็จ: ' + err.message);
    } finally {
      setRunning(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadMd = () => {
    if (!result) return;
    const base = (sourceName || 'document').replace(/\.[^/.]+$/, '');
    saveAs(new Blob([result], { type: 'text/markdown;charset=utf-8' }), `${base}-${modeId}.md`);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl tool-tile-violet flex items-center justify-center shrink-0">
            <Sparkles size={21} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">AI สรุป & แปลเอกสาร PDF</h2>
            <p className="text-xs text-gray-500">
              อัปโหลดไฟล์ PDF หรือวางข้อความยาวๆ เพื่อสรุปประเด็น แปลไทย-อังกฤษ หรือดึงตัวเลข/Action Items ด้วย Gemini AI
            </p>
          </div>
        </div>

        {!apiKey?.trim() && (
          <button
            type="button"
            onClick={onOpenApiKeySettings}
            className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto"
          >
            <Key size={14} /> ตั้งค่า Gemini API Key ก่อนใช้งาน
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.txt,.md"
        onChange={(e) => {
          if (e.target.files?.[0]) handleFileLoad(e.target.files[0]);
          e.target.value = '';
        }}
        className="hidden"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Upload / Extracted Text + Mode Picker (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-3">
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) handleFileLoad(f);
              }}
              className="rounded-xl border-2 border-dashed border-gray-300 hover:border-indigo-400 hover:bg-gray-50/70 p-5 text-center cursor-pointer transition-all space-y-2"
            >
              {extracting ? (
                <Loader2 size={24} className="mx-auto text-indigo-600 animate-spin" />
              ) : (
                <Upload size={24} className="mx-auto text-indigo-500" />
              )}
              <div className="text-xs font-semibold text-gray-800">
                {sourceName ? sourceName : 'คลิกหรือลากไฟล์ PDF / TXT มาวางที่นี่'}
              </div>
              <div className="text-[11px] text-gray-400">
                {pageCount > 0
                  ? `อ่านแล้ว ${pageCount} หน้า • ${extractedText.length.toLocaleString()} ตัวอักษร`
                  : 'หรือวางข้อความลงในช่องด้านล่างโดยตรง'}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-600">เนื้อหาเอกสาร</label>
                {extractedText && (
                  <button
                    type="button"
                    onClick={() => {
                      setExtractedText('');
                      setSourceName('');
                      setPageCount(0);
                      setResult('');
                      setErrorMsg('');
                    }}
                    className="text-[11px] text-red-600 hover:underline flex items-center gap-1"
                  >
                    <Trash2 size={11} /> ล้าง
                  </button>
                )}
              </div>
              <textarea
                rows={7}
                value={extractedText}
                onChange={(e) => setExtractedText(e.target.value)}
                placeholder="ข้อความที่ดึงจาก PDF จะมาปรากฏที่นี่ หรือคุณสามารถวางข้อความยาวๆ เองได้..."
                className="w-full p-2.5 rounded-xl border border-gray-200 text-xs leading-relaxed outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Mode Selector */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-3">
            <label className="block text-xs font-bold text-gray-700">เลือกสิ่งที่ต้องการให้ AI ทำ</label>
            <div className="grid grid-cols-1 gap-1.5">
              {MODES.map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModeId(m.id)}
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2.5 text-left transition-all ${
                      modeId === m.id
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                        : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <Icon size={15} className="shrink-0" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            {modeId === 'custom' && (
              <textarea
                rows={2}
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="เช่น ช่วยดึงเฉพาะเงื่อนไขการชำระเงินและค่าปรับ..."
                className="w-full p-2.5 rounded-xl border border-gray-200 text-xs outline-none focus:border-indigo-500"
              />
            )}

            <button
              type="button"
              disabled={running || !extractedText.trim()}
              onClick={handleRunAi}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition-all"
            >
              {running ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              <span>{running ? 'กำลังวิเคราะห์เอกสาร...' : 'เริ่มประมวลผลด้วย AI'}</span>
            </button>
          </div>
        </div>

        {/* Right: AI Output (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden min-h-[460px] flex flex-col">
          <div className="p-3.5 bg-gray-50 border-b border-gray-100 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
              <FileText size={14} className="text-indigo-600" /> ผลลัพธ์จาก AI
            </span>
            {result && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 text-xs font-semibold text-gray-700 flex items-center gap-1"
                >
                  {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                  <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMd}
                  className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Download size={13} /> โหลด .MD
                </button>
              </div>
            )}
          </div>

          <div className="p-5 flex-1 overflow-y-auto">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs mb-4">
                {errorMsg}
              </div>
            )}

            {running ? (
              <div className="h-72 flex flex-col items-center justify-center text-gray-400 gap-3">
                <Loader2 size={28} className="animate-spin text-indigo-500" />
                <p className="text-xs font-medium">Gemini กำลังอ่านและสรุปเอกสารให้คุณ...</p>
              </div>
            ) : result ? (
              <div className="prose prose-sm max-w-none text-gray-800 leading-relaxed">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{result}</ReactMarkdown>
              </div>
            ) : (
              <div className="h-72 flex flex-col items-center justify-center text-center text-gray-400 space-y-2">
                <Sparkles size={30} className="text-indigo-300" />
                <p className="text-sm font-semibold text-gray-600">พร้อมสรุปและแปลเอกสาร</p>
                <p className="text-xs max-w-sm">
                  อัปโหลดไฟล์ PDF หรือวางข้อความด้านซ้าย เลือกโหมดที่ต้องการ แล้วกด &ldquo;เริ่มประมวลผลด้วย AI&rdquo;
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default PdfAiSummary;
