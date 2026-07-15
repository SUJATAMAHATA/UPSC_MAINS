import React, { useState, useEffect, useMemo, useRef } from 'react';
import syllabusData from './data/syllabus.json';

// In production, set VITE_API_URL to your deployed backend URL (e.g. https://your-api.up.railway.app)
// Locally, Vite dev server proxies /progress, /currentAffairs, /answers → json-server on port 3000.
const API_URL = import.meta.env.VITE_API_URL || '';

export default function App() {
  // --- Core Application State ---
  const [activeTab, setActiveTab] = useState('qualifying');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Database tables states
  const [progressMap, setProgressMap] = useState({});
  const [currentAffairs, setCurrentAffairs] = useState([]);
  const [answers, setAnswers] = useState([]);
  
  // Loading & Action states
  const [isLoading, setIsLoading] = useState(true);
  const [saveFlash, setSaveFlash] = useState(false);
  const [openSections, setOpenSections] = useState({});
  
  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState('export'); // 'export' | 'import'
  const [modalText, setModalText] = useState('');
  
  // Form input states (Current Affairs)
  const [caInput, setCaInput] = useState('');
  const [caTag, setCaTag] = useState('GS1');
  const [caTopic, setCaTopic] = useState('');

  // Form input states (Answer Writing)
  const [awDate, setAwDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [awPaper, setAwPaper] = useState('GS1');
  const [awTopic, setAwTopic] = useState('');
  const [awWords, setAwWords] = useState('');
  const [awRating, setAwRating] = useState('3');

  // Timer for saving flash indicator
  const flashTimeoutRef = useRef(null);

  // --- Fetch Initial Data from JSON Server ---
  useEffect(() => {
    async function init() {
      try {
        const [progressRes, caRes, answersRes] = await Promise.all([
          fetch(`${API_URL}/progress`),
          fetch(`${API_URL}/currentAffairs`),
          fetch(`${API_URL}/answers`)
        ]);
        
        const progressList = await progressRes.json();
        const caList = await caRes.json();
        const answersList = await answersRes.json();

        // Convert progress list to lookup map.
        // Records are keyed by `syllabusId` (a field we control) because
        // json-server v1 always auto-generates its own `id` (nanoid) on POST.
        const pMap = {};
        progressList.forEach(item => {
          const key = item.syllabusId; // our stable syllabus item id, e.g. "q_en_1"
          if (key) {
            pMap[key] = {
              checked: item.checked,
              note: item.note || ''
            };
          }
        });

        setProgressMap(pMap);
        setCurrentAffairs(caList);
        setAnswers(answersList);
        
        // Open the first section of each paper by default
        const initialOpen = {};
        syllabusData.forEach(paper => {
          if (paper.subPapers && paper.subPapers[0] && paper.subPapers[0].sections && paper.subPapers[0].sections[0]) {
            initialOpen[`${paper.id}-${paper.subPapers[0].sections[0].title}`] = true;
          }
        });
        setOpenSections(initialOpen);

      } catch (err) {
        console.error("Failed to connect to backend database. Please ensure json-server is running on port 3000.", err);
      } finally {
        setIsLoading(false);
      }
    }
    init();
  }, []);

  // --- Helper to trigger Save Flash Indicator ---
  const triggerSaveFlash = () => {
    setSaveFlash(true);
    if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
    flashTimeoutRef.current = setTimeout(() => {
      setSaveFlash(false);
    }, 900);
  };

  // --- Database Sync functions ---
  const syncProgress = async (id, checked, note) => {
    try {
      // json-server v1 ALWAYS auto-generates its own `id` (nanoid) and ignores
      // any `id` field we send. So we store the syllabus item id as `syllabusId`
      // and query by it using a filter param — no GET /progress/:syllabusId needed.
      const searchRes = await fetch(`${API_URL}/progress?syllabusId=${encodeURIComponent(id)}`);
      const existing = await searchRes.json();

      if (existing.length > 0) {
        // Record found — PATCH using the json-server generated id
        await fetch(`${API_URL}/progress/${existing[0].id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ checked, note })
        });
      } else {
        // No record yet — POST and store syllabusId as a separate field
        await fetch(`${API_URL}/progress`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ syllabusId: id, checked, note })
        });
      }

      setProgressMap(prev => ({
        ...prev,
        [id]: { checked, note }
      }));

      triggerSaveFlash();
    } catch (err) {
      console.error("API sync error for progress", err);
    }
  };

  // --- Accordion Action ---
  const toggleAccordion = (paperId, title) => {
    const key = `${paperId}-${title}`;
    setOpenSections(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  // --- Checkbox toggle ---
  const handleCheckboxChange = (id, e) => {
    const checked = e.target.checked;
    const currentNote = progressMap[id]?.note || '';
    syncProgress(id, checked, currentNote);
  };

  // --- Note focus / blur save ---
  const handleNoteBlur = (id, text) => {
    const checked = progressMap[id]?.checked || false;
    syncProgress(id, checked, text);
  };

  const handleNoteChangeLocal = (id, text) => {
    setProgressMap(prev => ({
      ...prev,
      [id]: {
        ...(prev[id] || { checked: false }),
        note: text
      }
    }));
  };

  // --- Current Affairs Tag & Dynamic Topic List ---
  const availableCaTopics = useMemo(() => {
    const matchingPaper = syllabusData.find(p => p.id === caTag.toLowerCase());
    if (matchingPaper) {
      return matchingPaper.subPapers.flatMap(sp => sp.sections.map(s => s.title));
    }
    return [];
  }, [caTag]);

  // Sync CA Tag and reset topic dropdown
  useEffect(() => {
    setCaTopic('');
  }, [caTag]);

  // Add Current Affairs Entry
  const handleCaSubmit = async (e) => {
    e.preventDefault();
    const text = caInput.trim();
    if (!text) return;

    const newItem = {
      id: Date.now().toString(),
      text,
      tag: caTag,
      topic: caTopic,
      date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      done: false,
      rev: 0
    };

    try {
      const res = await fetch(`${API_URL}/currentAffairs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newItem)
      });
      const savedItem = await res.json();
      setCurrentAffairs(prev => [...prev, savedItem]);
      setCaInput('');
      triggerSaveFlash();
    } catch (err) {
      console.error("API error adding current affairs", err);
    }
  };

  // Toggle CA Item completion
  const handleCaToggle = async (item) => {
    try {
      const updatedDone = !item.done;
      await fetch(`${API_URL}/currentAffairs/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ done: updatedDone })
      });
      setCurrentAffairs(prev => prev.map(i => i.id === item.id ? { ...i, done: updatedDone } : i));
      triggerSaveFlash();
    } catch (err) {
      console.error("API error toggling current affairs", err);
    }
  };

  // Cycle CA Revision Count (0 -> 1 -> 2 -> 3 -> 0)
  const handleCaCycleRev = async (item) => {
    const nextRev = (item.rev + 1) % 4;
    try {
      await fetch(`${API_URL}/currentAffairs/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rev: nextRev })
      });
      setCurrentAffairs(prev => prev.map(i => i.id === item.id ? { ...i, rev: nextRev } : i));
      triggerSaveFlash();
    } catch (err) {
      console.error("API error cycling revision", err);
    }
  };

  // Delete CA Entry
  const handleCaDelete = async (id) => {
    try {
      await fetch(`${API_URL}/currentAffairs/${id}`, { method: 'DELETE' });
      setCurrentAffairs(prev => prev.filter(i => i.id !== id));
      triggerSaveFlash();
    } catch (err) {
      console.error("API error deleting current affairs", err);
    }
  };

  // --- Answer Writing Log Actions ---
  const handleAwSubmit = async (e) => {
    e.preventDefault();
    const topic = awTopic.trim();
    if (!topic) return;

    const newAnswer = {
      id: Date.now().toString(),
      date: awDate,
      paper: awPaper,
      topic,
      words: parseInt(awWords, 10) || 0,
      rating: parseInt(awRating, 10)
    };

    try {
      const res = await fetch(`${API_URL}/answers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newAnswer)
      });
      const savedAnswer = await res.json();
      setAnswers(prev => [...prev, savedAnswer]);
      setAwTopic('');
      setAwWords('');
      triggerSaveFlash();
    } catch (err) {
      console.error("API error logging answer", err);
    }
  };

  // Delete Answer Log Entry
  const handleAwDelete = async (id) => {
    try {
      await fetch(`${API_URL}/answers/${id}`, { method: 'DELETE' });
      setAnswers(prev => prev.filter(i => i.id !== id));
      triggerSaveFlash();
    } catch (err) {
      console.error("API error deleting answer log", err);
    }
  };

  // --- Derived Calculations & Progress Indicators ---
  
  // Total checklist items inside the entire database
  const totalSyllabusItems = useMemo(() => {
    let count = 0;
    syllabusData.forEach(paper => {
      paper.subPapers.forEach(sp => {
        sp.sections.forEach(s => {
          count += s.items.length;
        });
      });
    });
    return count;
  }, []);

  const checkedSyllabusItemsCount = useMemo(() => {
    let count = 0;
    Object.values(progressMap).forEach(val => {
      if (val.checked) count++;
    });
    return count;
  }, [progressMap]);

  const overallProgressPercentage = useMemo(() => {
    if (totalSyllabusItems === 0) return 0;
    return Math.round((checkedSyllabusItemsCount / totalSyllabusItems) * 100);
  }, [totalSyllabusItems, checkedSyllabusItemsCount]);

  // Statistics for each Paper Tab
  const paperStats = useMemo(() => {
    const stats = {};
    syllabusData.forEach(paper => {
      let total = 0;
      let checked = 0;
      paper.subPapers.forEach(sp => {
        sp.sections.forEach(s => {
          s.items.forEach(item => {
            total++;
            if (progressMap[item.id]?.checked) checked++;
          });
        });
      });
      stats[paper.id] = {
        total,
        checked,
        pct: total > 0 ? Math.round((checked / total) * 100) : 0
      };
    });
    return stats;
  }, [progressMap]);

  // Search filter logic
  const normalizedSearchQuery = searchQuery.trim().toLowerCase();
  
  // Check if a section has any matches
  const doesSectionMatchFilter = (section) => {
    if (!normalizedSearchQuery) return true;
    return section.items.some(item => 
      item.label.toLowerCase().includes(normalizedSearchQuery)
    );
  };

  // Force accordion open if search has text and section contains match
  const shouldSectionBeOpen = (paperId, title, sectionsMatch) => {
    if (normalizedSearchQuery) {
      return sectionsMatch;
    }
    return !!openSections[`${paperId}-${title}`];
  };

  // --- Current Affairs Stats ---
  const caStats = useMemo(() => {
    const total = currentAffairs.length;
    const done = currentAffairs.filter(c => c.done).length;
    return { total, done };
  }, [currentAffairs]);

  // --- Answer Writing Metrics & Trend Card Calculations ---
  const awStats = useMemo(() => {
    const total = answers.length;
    const counts = {};
    answers.forEach(i => {
      counts[i.paper] = (counts[i.paper] || 0) + 1;
    });
    const summaryStr = Object.entries(counts)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ');
    return { total, summaryStr };
  }, [answers]);

  const awTrendMetrics = useMemo(() => {
    if (answers.length === 0) return null;
    const total = answers.length;
    const avgWords = Math.round(answers.reduce((s, i) => s + i.words, 0) / total);
    const avgRating = answers.reduce((s, i) => s + i.rating, 0) / total;
    
    // Last 5 ratings vs overall comparison
    const last5 = answers.slice(-5);
    const last5Avg = last5.reduce((s, i) => s + i.rating, 0) / last5.length;
    const diff = last5Avg - avgRating;
    
    let arrow = '—';
    if (diff > 0.05) arrow = '▲';
    else if (diff < -0.05) arrow = '▼';

    return {
      total,
      avgWords,
      avgRating: avgRating.toFixed(1),
      last5Avg: last5Avg.toFixed(1),
      arrow,
      diff
    };
  }, [answers]);

  // --- Export / Import operations ---
  const handleExportClick = () => {
    const exportState = {
      checked: {},
      notes: {},
      ca: currentAffairs,
      aw: answers
    };

    // Populate checked & notes from current progress map
    Object.entries(progressMap).forEach(([id, val]) => {
      exportState.checked[id] = val.checked;
      if (val.note) exportState.notes[id] = val.note;
    });

    setModalText(JSON.stringify(exportState));
    setModalMode('export');
    setModalOpen(true);
  };

  const handleImportClick = () => {
    setModalText('');
    setModalMode('import');
    setModalOpen(true);
  };

  const executeImport = async () => {
    try {
      const parsed = JSON.parse(modalText);
      if (!parsed || (typeof parsed !== 'object')) {
        throw new Error();
      }

      setIsLoading(true);
      setModalOpen(false);

      // 1. Rebuild Local Map state
      const newProgressMap = {};
      const progressPayloads = [];

      if (parsed.checked) {
        Object.entries(parsed.checked).forEach(([syllabusId, checked]) => {
          const note = parsed.notes?.[syllabusId] || '';
          newProgressMap[syllabusId] = { checked: !!checked, note };
          // Store as syllabusId field — json-server v1 will auto-generate its own id
          progressPayloads.push({ syllabusId, checked: !!checked, note });
        });
      }

      // 2. Fetch existing records on backend to delete and reset database cleanly
      const [oldProg, oldCa, oldAw] = await Promise.all([
        fetch(`${API_URL}/progress`).then(r => r.json()),
        fetch(`${API_URL}/currentAffairs`).then(r => r.json()),
        fetch(`${API_URL}/answers`).then(r => r.json())
      ]);

      // Delete old progress records
      await Promise.all(oldProg.map(item => 
        fetch(`${API_URL}/progress/${item.id}`, { method: 'DELETE' })
      ));
      // Delete old current affairs records
      await Promise.all(oldCa.map(item => 
        fetch(`${API_URL}/currentAffairs/${item.id}`, { method: 'DELETE' })
      ));
      // Delete old answer logs
      await Promise.all(oldAw.map(item => 
        fetch(`${API_URL}/answers/${item.id}`, { method: 'DELETE' })
      ));

      // 3. Upload new database records in parallel
      await Promise.all([
        ...progressPayloads.map(body => 
          fetch(`${API_URL}/progress`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          })
        ),
        ...(parsed.ca || []).map(item => 
          fetch(`${API_URL}/currentAffairs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item)
          })
        ),
        ...(parsed.aw || []).map(item => 
          fetch(`${API_URL}/answers`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item)
          })
        )
      ]);

      // 4. Update frontend State
      setProgressMap(newProgressMap);
      setCurrentAffairs(parsed.ca || []);
      setAnswers(parsed.aw || []);
      
      triggerSaveFlash();
    } catch (e) {
      alert("Invalid JSON format. Make sure the code copy is complete.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleModalConfirm = () => {
    if (modalMode === 'export') {
      navigator.clipboard.writeText(modalText);
      triggerSaveFlash();
      setModalOpen(false);
    } else {
      executeImport();
    }
  };

  // Render Loader if initial loading
  if (isLoading) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '80vh',
        fontFamily: "var(--font-mono)",
        color: "var(--navy)"
      }}>
        <div style={{ fontSize: '2rem', marginBottom: '10px', transform: 'rotate(-5deg)' }}>📜 Loading ledger...</div>
        <p style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>Fetching your preparation records from the database</p>
      </div>
    );
  }

  // Find active paper details
  const activePaperData = syllabusData.find(p => p.id === activeTab);

  return (
    <div>
      {/* ---------- Header / Cover ---------- */}
      <header>
        <h1>UPSC Mains Syllabus Register</h1>
        <p className="tagline">A Personal File — Track Every Micro-Topic, Current Affair & Practice Answer</p>
        <hr className="rule" />
      </header>

      {/* ---------- Overall Progress Stamp ---------- */}
      <div className="overall-progress-container">
        <div className="stamp">
          <span className="pct">{overallProgressPercentage}%</span>
          <span className="lbl">Syllabus<br />Covered</span>
        </div>
        <div className="ledger-wrap">
          <strong>Overall Progress</strong> <span className="counts">({checkedSyllabusItemsCount}/{totalSyllabusItems} sub-topics mastered)</span>
          <div className="progress-bar-bg">
            <div className="progress-bar-fill" style={{ width: `${overallProgressPercentage}%` }}></div>
          </div>
        </div>
      </div>

      {/* ---------- Toolbar: search + export/import ---------- */}
      <div className="toolbar">
        <div className="search-wrap">
          {activeTab !== 'currentaffairs' && activeTab !== 'answerwriting' ? (
            <input 
              type="text" 
              placeholder="Filter this paper's micro-topics…" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          ) : (
            <div style={{ height: '39px' }}></div>
          )}
        </div>
        <div className="toolbar-actions">
          <button className="tool-btn small" onClick={handleExportClick}>Export</button>
          <button className="tool-btn small" onClick={handleImportClick}>Import</button>
          <span className={`save-flash ${saveFlash ? 'show' : ''}`}>✓ saved</span>
        </div>
      </div>

      {/* ---------- Folder Tabs Navigation ---------- */}
      <div className="tabs-container">
        {syllabusData.map(paper => {
          const stats = paperStats[paper.id];
          return (
            <button 
              key={paper.id} 
              className={`tab-btn ${activeTab === paper.id ? 'active' : ''}`}
              onClick={() => { setActiveTab(paper.id); setSearchQuery(''); }}
            >
              {paper.title}
              <span className="tab-pct">
                {stats ? `${stats.checked}/${stats.total} · ${stats.pct}%` : ''}
              </span>
            </button>
          );
        })}
        <button 
          className={`tab-btn ${activeTab === 'currentaffairs' ? 'active' : ''}`}
          onClick={() => setActiveTab('currentaffairs')}
        >
          Current Affairs
        </button>
        <button 
          className={`tab-btn ${activeTab === 'answerwriting' ? 'active' : ''}`}
          onClick={() => setActiveTab('answerwriting')}
        >
          Answer Writing
        </button>
      </div>

      {/* ---------- TAB CONTENTS ---------- */}
      
      {/* 1. Static Syllabus Tabs */}
      {activePaperData && (
        <div className="tab-content">
          {activePaperData.subPapers.map((subPaper, subIndex) => {
            const paperStatsObj = paperStats[activeTab];
            
            // Filter sections that match search query
            const matchedSections = subPaper.sections.filter(doesSectionMatchFilter);

            return (
              <div key={subIndex} style={{ marginTop: subIndex > 0 ? '30px' : '0' }}>
                <div className="paper-title">
                  {subPaper.title}
                  <span className="paper-pct">
                    {paperStatsObj ? `${paperStatsObj.checked}/${paperStatsObj.total} · ${paperStatsObj.pct}%` : ''}
                  </span>
                </div>

                {matchedSections.length === 0 ? (
                  <div className="no-match-note">
                    No micro-topics match that search on this paper.
                  </div>
                ) : (
                  matchedSections.map((section, secIndex) => {
                    const secMatch = normalizedSearchQuery !== '';
                    const isOpen = shouldSectionBeOpen(activeTab, section.title, secMatch);
                    
                    return (
                      <div key={secIndex} className={`subject-block ${isOpen ? 'open' : ''}`}>
                        <div className="subject-header" onClick={() => toggleAccordion(activeTab, section.title)}>
                          <span className="htext">
                            <span className="subject-header-prefix">{(secIndex + 1).toString().padStart(2, '0')}.</span>
                            {section.title}
                          </span>
                        </div>
                        
                        {isOpen && (
                          <ul className="micro-list">
                            {section.items.map(item => {
                              // Filter individual item inside section list
                              const itemMatches = !normalizedSearchQuery || item.label.toLowerCase().includes(normalizedSearchQuery);
                              if (!itemMatches) return null;

                              const hasNote = !!(progressMap[item.id]?.note?.trim());
                              const isChecked = !!(progressMap[item.id]?.checked);
                              const noteBoxOpen = openSections[`notebox-${item.id}`];

                              return (
                                <li key={item.id} className="micro-item">
                                  <div className="micro-row">
                                    <input 
                                      type="checkbox" 
                                      id={item.id}
                                      checked={isChecked}
                                      onChange={(e) => handleCheckboxChange(item.id, e)}
                                    />
                                    <label htmlFor={item.id}>{item.label}</label>
                                    <button 
                                      type="button" 
                                      className={`note-toggle ${hasNote ? 'has-note' : ''}`}
                                      onClick={() => toggleAccordion('notebox', item.id)}
                                    >
                                      🖉
                                    </button>
                                  </div>
                                  
                                  {noteBoxOpen && (
                                    <div className="micro-note">
                                      <textarea 
                                        placeholder="Add study links, checklist notes, or references here…"
                                        value={progressMap[item.id]?.note || ''}
                                        onChange={(e) => handleNoteChangeLocal(item.id, e.target.value)}
                                        onBlur={(e) => handleNoteBlur(item.id, e.target.value)}
                                      />
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 2. TAB: Current Affairs Register */}
      {activeTab === 'currentaffairs' && (
        <div className="tab-content">
          <div className="paper-title">Current Affairs Register</div>

          <form className="tool-form" onSubmit={handleCaSubmit}>
            <input 
              type="text" 
              placeholder="e.g. SC verdict on electoral bonds — Article 19(1)(a) angle" 
              value={caInput}
              onChange={(e) => setCaInput(e.target.value)}
              required 
            />
            <select value={caTag} onChange={(e) => setCaTag(e.target.value)}>
              <option value="GS1">GS1</option>
              <option value="GS2">GS2</option>
              <option value="GS3">GS3</option>
              <option value="GS4">GS4</option>
              <option value="Essay">Essay</option>
              <option value="Optional">Optional</option>
            </select>
            <select value={caTopic} onChange={(e) => setCaTopic(e.target.value)}>
              <option value="">Link to micro-topic (optional)</option>
              {availableCaTopics.map((title, index) => (
                <option key={index} value={title}>{title}</option>
              ))}
            </select>
            <button type="submit" className="tool-btn">File Entry</button>
          </form>

          <div className="stat-line">
            {caStats.done}/{caStats.total} revised
          </div>

          <ul className="entry-list">
            {currentAffairs.length === 0 ? (
              <li className="empty-note">No entries yet — file a current-affairs note above.</li>
            ) : (
              currentAffairs.slice().reverse().map(item => (
                <li key={item.id} className={`entry-row ${item.done ? 'done' : ''}`}>
                  <input 
                    type="checkbox" 
                    checked={item.done} 
                    onChange={() => handleCaToggle(item)} 
                  />
                  <span className="entry-tag">{item.tag}</span>
                  {item.topic && <span className="entry-topic" title={item.topic}>{item.topic}</span>}
                  <span className="entry-text">{item.text}</span>
                  <span className="entry-date">{item.date}</span>
                  <button 
                    type="button" 
                    className="entry-rev" 
                    data-rev={item.rev || 0}
                    onClick={() => handleCaCycleRev(item)}
                    title="Revision passes — click to log"
                  >
                    {(item.rev > 0) ? '●'.repeat(item.rev) : '○ rev'}
                  </button>
                  <button className="entry-del" onClick={() => handleCaDelete(item.id)}>✕</button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}

      {/* 3. TAB: Answer Writing Practice Log */}
      {activeTab === 'answerwriting' && (
        <div className="tab-content">
          <div className="paper-title">Answer Writing Practice Log</div>

          <div className="trend-box">
            {awTrendMetrics ? (
              <>
                <div className="trend-card">
                  <div className="tc-label">Answers logged</div>
                  <div className="tc-value">{awTrendMetrics.total}</div>
                </div>
                <div className="trend-card">
                  <div className="tc-label">Avg. words</div>
                  <div className="tc-value">{awTrendMetrics.avgWords}</div>
                </div>
                <div className="trend-card">
                  <div className="tc-label">Avg. rating</div>
                  <div className="tc-value">{awTrendMetrics.avgRating}★</div>
                </div>
                <div className="trend-card">
                  <div className="tc-label">Last 5 vs overall</div>
                  <div className="tc-value">
                    {awTrendMetrics.last5Avg}★{' '}
                    <span className={awTrendMetrics.diff > 0.05 ? 'arrow-up' : awTrendMetrics.diff < -0.05 ? 'arrow-down' : ''}>
                      {awTrendMetrics.arrow}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-note" style={{ width: '100%' }}>No trend metrics calculated yet.</div>
            )}
          </div>

          <form className="tool-form" onSubmit={handleAwSubmit}>
            <input 
              type="date" 
              value={awDate}
              onChange={(e) => setAwDate(e.target.value)}
            />
            <select value={awPaper} onChange={(e) => setAwPaper(e.target.value)}>
              <option value="Essay">Essay</option>
              <option value="GS1">GS1</option>
              <option value="GS2">GS2</option>
              <option value="GS3">GS3</option>
              <option value="GS4">GS4</option>
              <option value="Optional">Optional</option>
            </select>
            <input 
              type="text" 
              placeholder="Question / topic attempted" 
              value={awTopic}
              onChange={(e) => setAwTopic(e.target.value)}
              required 
            />
            <input 
              type="number" 
              placeholder="Words" 
              min="0" 
              style={{ width: '90px' }}
              value={awWords}
              onChange={(e) => setAwWords(e.target.value)}
            />
            <select value={awRating} onChange={(e) => setAwRating(e.target.value)}>
              <option value="1">★☆☆☆☆</option>
              <option value="2">★★☆☆☆</option>
              <option value="3">★★★☆☆</option>
              <option value="4">★★★★☆</option>
              <option value="5">★★★★★</option>
            </select>
            <button type="submit" className="tool-btn">Log Answer</button>
          </form>

          <div className="stat-line">
            {awStats.total > 0 
              ? `${awStats.total} answers written — ${awStats.summaryStr}` 
              : 'Start logging your practice answers.'}
          </div>

          <table className="aw-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Paper</th>
                <th>Topic</th>
                <th>Words</th>
                <th>Self-Rating</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {answers.length === 0 ? (
                <tr>
                  <td colSpan="6" className="empty-note">No answers logged yet.</td>
                </tr>
              ) : (
                answers.slice().reverse().map(item => (
                  <tr key={item.id}>
                    <td>{item.date}</td>
                    <td><span className="entry-tag">{item.paper}</span></td>
                    <td>{item.topic}</td>
                    <td>{item.words || 0}</td>
                    <td className="stars">
                      {'★'.repeat(item.rating)}{'☆'.repeat(5 - item.rating)}
                    </td>
                    <td>
                      <button className="entry-del" onClick={() => handleAwDelete(item.id)}>✕</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ---------- Export/Import Modal ---------- */}
      {modalOpen && (
        <div className="modal-bg open">
          <div className="modal-box">
            <h3>{modalMode === 'export' ? 'Export Progress' : 'Import Progress'}</h3>
            <p className="hint">
              {modalMode === 'export' 
                ? 'Copy this code somewhere safe. Paste it back in via Import on any device to restore everything — syllabus ticks, notes, current affairs, and your answer log.'
                : 'Paste a previously exported code below, then confirm. This will overwrite current progress in this database.'}
            </p>
            <textarea 
              value={modalText}
              onChange={(e) => setModalText(e.target.value)}
              readOnly={modalMode === 'export'}
              onClick={modalMode === 'export' ? (e) => e.target.select() : undefined}
            />
            <div className="modal-actions">
              <button className="tool-btn small" onClick={() => setModalOpen(false)}>Close</button>
              <button className="tool-btn small" onClick={handleModalConfirm}>
                {modalMode === 'export' ? 'Copy' : 'Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
