import { useState, useEffect } from "react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Calendar,
  Video,
  UserCheck,
  CheckCircle2,
  Navigation,
  Loader2,
  FileText,
  Upload,
  Trash2,
  Sparkles,
  HeartPulse,
  Apple,
  X,
  Activity,
  Image as ImageIcon,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/firebaseconfig";
import { collection, query, where, onSnapshot, getDocs } from "firebase/firestore";
import { toast } from "sonner";
import { Link } from "react-router-dom";

interface Appointment {
  id?: string;
  tokenId?: string;
  doctor: string;
  specialty: string;
  hospital: string;
  consultationMode: string;
  date: string;
  time: string;
  fee: number;
  paymentStatus: string;
  status: string;
  records?: any[];
}

interface MedicalDoc {
  id: string;
  name: string;
  category: string;
  date: string;
  size: string;
  fileBase64?: string;
  mimeType?: string;
}

interface Biomarker {
  parameter: string;
  value: string;
  range: string;
  status: "normal" | "low" | "high";
}

interface AIAnalysisResult {
  reportTitle: string;
  analyzedAt: string;
  urgency: "Normal" | "Moderate" | "Critical";
  documentType?: string;
  biomarkers: Biomarker[];
  summary: string[];
  dietPrecautions: string[];
}

const PatientDashboard = () => {
  const { user, loading: authLoading } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [medicalDocs, setMedicalDocs] = useState<MedicalDoc[]>([]);
  const [newDocTitle, setNewDocTitle] = useState("");
  const [newDocCategory, setNewDocCategory] = useState("Lab Report");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);

  // AI Analysis State
  const [analyzingDocId, setAnalyzingDocId] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysisResult | null>(null);

  useEffect(() => {
    if (authLoading) return;

    const lastConfirmed = sessionStorage.getItem("lastConfirmedToken");
    const cachedAppt: Appointment | null = lastConfirmed ? JSON.parse(lastConfirmed) : null;

    if (!user) {
      if (cachedAppt) setAppointments([cachedAppt]);
      setLoading(false);
      return;
    }

    const apptsRef = collection(db, "appointments");
    const q = query(apptsRef, where("patientEmail", "==", user.email || "patient@mediconnect.demo"));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Appointment[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...(docSnap.data() as Appointment) });
        });

        if (list.length === 0 && cachedAppt) list.push(cachedAppt);
        setAppointments(list);
        setLoading(false);
      },
      async () => {
        try {
          const allDocs = await getDocs(apptsRef);
          const fallbackList: Appointment[] = [];
          allDocs.forEach((docSnap) => {
            fallbackList.push({ id: docSnap.id, ...(docSnap.data() as Appointment) });
          });
          setAppointments(fallbackList.length > 0 ? fallbackList : cachedAppt ? [cachedAppt] : []);
        } catch {
          if (cachedAppt) setAppointments([cachedAppt]);
        }
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user, authLoading]);

  // Handle upload with automatic canvas compression for photos
  const handleFileUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocTitle.trim()) {
      toast.error("Please enter a document title.");
      return;
    }
    if (!selectedFile) {
      toast.error("Please select an image or document.");
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const rawBase64 = event.target?.result as string;

      if (selectedFile.type.startsWith("image/")) {
        const img = new Image();
        img.src = rawBase64;
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const MAX_WIDTH = 1000;
          const scaleSize = MAX_WIDTH / img.width;
          canvas.width = Math.min(img.width, MAX_WIDTH);
          canvas.height = img.width > MAX_WIDTH ? img.height * scaleSize : img.height;

          const ctx = canvas.getContext("2d");
          ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressedBase64 = canvas.toDataURL("image/jpeg", 0.85);

          const newRecord: MedicalDoc = {
            id: `doc_${Date.now()}`,
            name: newDocTitle.trim(),
            category: newDocCategory,
            date: "Just now",
            size: `${(compressedBase64.length / (1024 * 1024)).toFixed(2)} MB`,
            fileBase64: compressedBase64,
            mimeType: "image/jpeg",
          };

          setMedicalDocs([newRecord, ...medicalDocs]);
          setNewDocTitle("");
          setSelectedFile(null);
          toast.success("Document optimized and added to vault.");
        };
      } else {
        const newRecord: MedicalDoc = {
          id: `doc_${Date.now()}`,
          name: newDocTitle.trim(),
          category: newDocCategory,
          date: "Just now",
          size: `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`,
          fileBase64: rawBase64,
          mimeType: selectedFile.type || "application/pdf",
        };

        setMedicalDocs([newRecord, ...medicalDocs]);
        setNewDocTitle("");
        setSelectedFile(null);
        toast.success("Document added to vault.");
      }
    };

    reader.readAsDataURL(selectedFile);
  };

  const handleDeleteDoc = (id: string) => {
    setMedicalDocs(medicalDocs.filter((d) => d.id !== id));
    toast.success("Document removed from vault.");
  };

  const handleTriggerAIAnalysis = async (docItem: MedicalDoc) => {
    if (!docItem.fileBase64) {
      toast.error("Document file data not found in buffer.");
      return;
    }

    setAnalyzingDocId(docItem.id);
    try {
      const res = await fetch(
        "http://127.0.0.1:5001/bedtracker-web/asia-south1/analyzeMedicalReport",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            docTitle: docItem.name,
            category: docItem.category,
            fileBase64: docItem.fileBase64,
            mimeType: docItem.mimeType,
          }),
        }
      );

      if (!res.ok) throw new Error("AI analysis service unavailable.");
      const data = await res.json();
      setAiAnalysis(data);
    } catch (err: any) {
      toast.error(err.message || "Failed to analyze document with AI.");
    } finally {
      setAnalyzingDocId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-between">
      <Header />

      <main className="container mx-auto px-4 py-8 max-w-6xl flex-1">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-200 text-sky-950 border border-sky-300 text-xs font-black mb-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Patient Health & Care Command
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-950">
              Welcome, {user?.name || user?.email?.split("@")[0] || "Patient"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 font-semibold">
              Manage verified OPD tokens, telemetry schedules, and run Multimodal Clinical AI analyses.
            </p>
          </div>

          <Link to="/doctors">
            <Button className="bg-slate-950 hover:bg-slate-800 text-white font-black rounded-2xl text-xs sm:text-sm h-12 px-6 shadow-sm">
              <Calendar className="w-4 h-4 mr-2" /> Book New Consultation
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Scheduled OPD Tokens */}
          <div className="lg:col-span-6 space-y-6">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
              Scheduled Appointments ({appointments.length})
            </h2>

            {loading ? (
              <div className="py-20 flex flex-col items-center justify-center space-y-3 bg-white rounded-2xl border-2 border-slate-300">
                <Loader2 className="w-8 h-8 animate-spin text-sky-700" />
                <p className="text-xs font-bold text-slate-700">Syncing tokens...</p>
              </div>
            ) : appointments.length === 0 ? (
              <Card className="border-2 border-slate-300 bg-white text-center py-14 rounded-2xl">
                <CardContent className="space-y-4">
                  <div className="w-12 h-12 bg-slate-100 text-slate-600 rounded-full flex items-center justify-center mx-auto">
                    <Calendar className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-black text-slate-950">No active appointments</h3>
                    <p className="text-xs text-slate-600 max-w-sm mx-auto font-medium">
                      Select a specialist doctor to allocate your instant OPD queue pass.
                    </p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              appointments.map((appt, idx) => {
                const isOnline = appt.consultationMode?.toLowerCase().includes("online");
                const tokenCode = appt.tokenId || `MC-${900120 + idx}`;

                return (
                  <Card key={appt.id || idx} className="border-2 border-slate-300 bg-white rounded-2xl shadow-sm overflow-hidden">
                    <div className="h-1.5 w-full bg-slate-950" />
                    <CardHeader className="p-5 pb-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="text-xs font-mono font-black bg-slate-950 text-white px-2.5 py-1 rounded-md">
                            TOKEN: {tokenCode}
                          </span>
                          <Badge className="bg-emerald-100 text-emerald-950 border border-emerald-300 text-[11px] font-black">
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600" /> Confirmed & Verified
                          </Badge>
                        </div>

                        <Badge className={`text-xs font-black ${isOnline ? "bg-blue-100 text-blue-950 border-blue-300" : "bg-emerald-100 text-emerald-950 border-emerald-300"}`}>
                          {isOnline ? <Video className="w-3.5 h-3.5 mr-1" /> : <UserCheck className="w-3.5 h-3.5 mr-1" />}
                          {isOnline ? "Video Call" : "In-Clinic Visit"}
                        </Badge>
                      </div>
                    </CardHeader>

                    <CardContent className="p-5 pt-2 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200">
                        <div>
                          <p className="text-[10px] text-slate-500 font-bold uppercase">Doctor</p>
                          <p className="text-sm font-black text-slate-950">{appt.doctor}</p>
                          <p className="text-xs text-sky-800 font-bold">{appt.specialty}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-500 font-bold uppercase">Timing</p>
                          <p className="text-xs font-black text-slate-900 mt-0.5">{appt.date}</p>
                          <p className="text-xs font-bold text-emerald-700">{appt.time}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-500 font-bold uppercase">Center</p>
                          <p className="text-xs font-bold text-slate-900 mt-0.5">{appt.hospital}</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                        <span className="text-xs font-black text-slate-900">Fee: ₹{appt.fee || 1000}</span>
                        {isOnline ? (
                          <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white font-black text-xs h-9 rounded-xl">
                            <Video className="w-3.5 h-3.5 mr-1.5" /> Join Telehealth Call
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" className="border-2 border-slate-300 text-xs font-black h-9 rounded-xl" onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(appt.hospital)}`, "_blank")}>
                            <Navigation className="w-3.5 h-3.5 mr-1.5" /> Directions
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          {/* Right Column: Multimodal Medical Records Vault & AI Engine */}
          <div className="lg:col-span-6 space-y-6">
            <Card className="border-2 border-slate-300 bg-white rounded-2xl shadow-sm">
              <CardHeader className="pb-3 border-b border-slate-200">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-black flex items-center gap-2 text-slate-950">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" /> Multimodal Clinical Vault
                  </CardTitle>
                  <Badge className="bg-sky-100 text-sky-900 border-sky-300 text-[10px] font-black gap-1">
                    <Sparkles className="w-3 h-3 text-sky-600" /> Gemini 2.5 Flash
                  </Badge>
                </div>
                <CardDescription className="text-xs text-slate-600 font-semibold">
                  Upload raw lab PDFs, skin allergy photos, or prescriptions for instant biomarker extraction.
                </CardDescription>
              </CardHeader>

              <CardContent className="pt-4 space-y-4">
                <form onSubmit={handleFileUpload} className="space-y-3 bg-slate-50 p-4 rounded-2xl border-2 border-slate-200">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-black text-slate-900">Document / Photo Title</Label>
                    <Input
                      placeholder="e.g. Skin Allergy Rash / Blood Hemogram Report"
                      value={newDocTitle}
                      onChange={(e) => setNewDocTitle(e.target.value)}
                      className="text-xs font-bold border-2 border-slate-300 bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[11px] font-bold text-slate-700">Category</Label>
                      <select
                        value={newDocCategory}
                        onChange={(e) => setNewDocCategory(e.target.value)}
                        className="w-full h-9 border-2 border-slate-300 rounded-xl px-2 text-xs font-bold bg-white"
                      >
                        <option value="Lab Report">Lab Report</option>
                        <option value="Allergy / Skin Condition">Allergy / Skin Condition</option>
                        <option value="Prescription">Prescription</option>
                        <option value="Radiology / Scan">Radiology / Scan</option>
                      </select>
                    </div>

                    <div>
                      <Label className="text-[11px] font-bold text-slate-700">Attach File (Image / PDF)</Label>
                      <Input
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                        className="text-xs font-bold border-2 border-slate-300 bg-white file:mr-2 file:py-0.5 file:px-2 file:rounded-md file:border-0 file:text-xs file:bg-slate-900 file:text-white"
                      />
                    </div>
                  </div>

                  <Button type="submit" className="w-full text-xs font-black h-10 bg-slate-950 hover:bg-slate-800 text-white rounded-xl">
                    <Upload className="w-3.5 h-3.5 mr-1.5" /> Save Document to Vault
                  </Button>
                </form>

                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {medicalDocs.length === 0 ? (
                    <p className="text-center text-xs text-slate-500 py-6 border-2 border-dashed rounded-xl">
                      No files uploaded yet. Add a blood test report or an allergy photo to test the AI.
                    </p>
                  ) : (
                    medicalDocs.map((docItem) => (
                      <div
                        key={docItem.id}
                        className="p-3.5 rounded-2xl border-2 border-slate-200 bg-white shadow-xs space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="p-2 bg-sky-100 text-sky-900 rounded-xl shrink-0">
                              {docItem.category.includes("Allergy") ? (
                                <ImageIcon className="w-4 h-4 text-sky-700" />
                              ) : (
                                <FileText className="w-4 h-4 text-sky-700" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-black text-slate-950 truncate">{docItem.name}</p>
                              <p className="text-[10px] text-slate-500 font-bold">
                                {docItem.category} • {docItem.size}
                              </p>
                            </div>
                          </div>

                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-slate-400 hover:text-rose-600 shrink-0"
                            onClick={() => handleDeleteDoc(docItem.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>

                        <Button
                          size="sm"
                          disabled={analyzingDocId === docItem.id}
                          className="w-full text-xs font-black h-8 bg-sky-50 hover:bg-sky-100 text-sky-950 border-2 border-sky-300 rounded-xl flex items-center justify-center gap-1.5"
                          onClick={() => handleTriggerAIAnalysis(docItem)}
                        >
                          {analyzingDocId === docItem.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-700" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-sky-600" />
                          )}
                          {analyzingDocId === docItem.id ? "Analyzing with Gemini Engine..." : "Analyze with Multimodal AI"}
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>

      {/* AI Diagnostic Output Modal */}
      {aiAnalysis && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <Card className="w-full max-w-xl bg-white rounded-3xl border-2 border-slate-300 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <CardHeader className="bg-slate-950 text-white p-5 shrink-0 flex flex-row items-center justify-between">
              <div>
                <div className="inline-flex items-center gap-1.5 bg-sky-900/80 border border-sky-400/50 px-2.5 py-0.5 rounded-md text-[10px] font-black text-sky-300 mb-1">
                  <Sparkles className="w-3 h-3 text-sky-400" /> Gemini Clinical Reasoning Engine
                </div>
                <CardTitle className="text-base font-black text-white">{aiAnalysis.reportTitle}</CardTitle>
                <CardDescription className="text-xs text-slate-300">
                  Processed at {aiAnalysis.analyzedAt} • Urgency:{" "}
                  <span
                    className={`font-black uppercase ${
                      aiAnalysis.urgency === "Critical"
                        ? "text-rose-400"
                        : aiAnalysis.urgency === "Moderate"
                        ? "text-amber-400"
                        : "text-emerald-400"
                    }`}
                  >
                    {aiAnalysis.urgency}
                  </span>
                </CardDescription>
              </div>
              <button
                onClick={() => setAiAnalysis(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </CardHeader>

            <CardContent className="p-6 overflow-y-auto space-y-5 flex-1">
              {aiAnalysis.biomarkers && aiAnalysis.biomarkers.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-sky-700" /> Extracted Clinical Biomarkers
                  </h4>
                  <div className="border-2 border-slate-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100 text-slate-700 font-black border-b border-slate-200">
                        <tr>
                          <th className="p-2.5">Parameter</th>
                          <th className="p-2.5">Observed</th>
                          <th className="p-2.5">Reference Range</th>
                          <th className="p-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-bold">
                        {aiAnalysis.biomarkers.map((b, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="p-2.5 text-slate-900">{b.parameter}</td>
                            <td className="p-2.5 font-black text-slate-950">{b.value}</td>
                            <td className="p-2.5 text-slate-500">{b.range || "N/A"}</td>
                            <td className="p-2.5">
                              <Badge
                                className={`text-[10px] font-black border-none ${
                                  b.status === "normal"
                                    ? "bg-emerald-100 text-emerald-900"
                                    : "bg-rose-100 text-rose-900"
                                }`}
                              >
                                {b.status?.toUpperCase() || "NORMAL"}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="p-4 rounded-2xl bg-sky-50 border-2 border-sky-200 space-y-2">
                <h4 className="text-xs font-black text-sky-950 flex items-center gap-1.5">
                  <HeartPulse className="w-4 h-4 text-sky-700" /> Plain-English Clinical Summary
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-800 font-medium">
                  {aiAnalysis.summary.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="text-sky-600 font-black">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-200 space-y-2">
                <h4 className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                  <Apple className="w-4 h-4 text-emerald-700" /> Recommended Patient Precautions
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-800 font-medium">
                  {aiAnalysis.dietPrecautions.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <Footer />
    </div>
  );
};

export default PatientDashboard;