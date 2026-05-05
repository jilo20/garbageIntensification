import { useState, useEffect, useRef } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import './App.css';

const BACKEND_HOST = window.location.hostname;
const API_REPORTS_URL = `http://${BACKEND_HOST}:8000/api/inference/reports/`;
const API_ALERTS_URL = `http://${BACKEND_HOST}:8000/api/inference/alerts/`;
const API_INGEST_URL = `http://${BACKEND_HOST}:8000/api/inference/mobile/ingest/`;
const WS_ANALYTICS_URL = `ws://${BACKEND_HOST}:8000/ws/analytics/`;

function Dashboard() {
  const [reports, setReports] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedReport, setSelectedReport] = useState(null);
  const [analyzingId, setAnalyzingId] = useState(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [reportsRes, alertsRes] = await Promise.all([
        fetch(API_REPORTS_URL),
        fetch(API_ALERTS_URL)
      ]);
      
      if (!reportsRes.ok) throw new Error('Failed to fetch reports');
      const reportsData = await reportsRes.json();
      setReports(reportsData);

      if (alertsRes.ok) {
        const alertsData = await alertsRes.json();
        setAlerts(alertsData);
      }
      
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    
    let socket;
    const connect = () => {
      socket = new WebSocket(WS_ANALYTICS_URL);
      
      socket.onopen = () => console.log('✅ WebSocket Connected');
      
      socket.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          console.log('🔔 New Message Received:', data);
          
          if (data.type === 'analytics_update') {
            setReports(currentReports => {
              if (currentReports.some(r => r.id === data.message.id)) return currentReports;
              return [data.message, ...currentReports];
            });
          } else if (data.type === 'trash_alert') {
            setAlerts(currentAlerts => {
              if (currentAlerts.some(a => a.id === data.message.id)) return currentAlerts;
              return [data.message, ...currentAlerts];
            });
          }
        } catch (err) {
          console.error('Error processing WebSocket message:', err);
        }
      };

      socket.onclose = () => {
        console.log('❌ WebSocket Disconnected. Retrying in 3s...');
        setTimeout(connect, 3000);
      };

      socket.onerror = (err) => console.error('WebSocket Error:', err);
    };

    connect();
    return () => socket?.close();
  }, []);

  const handleAnalyze = async (alertId) => {
    setAnalyzingId(alertId);
    try {
      const res = await fetch(`http://${BACKEND_HOST}:8000/api/inference/alerts/${alertId}/analyze/`, {
        method: 'POST'
      });
      if (!res.ok) throw new Error('AI Analysis failed');
      const updatedAlert = await res.json();
      setAlerts(current => current.map(a => a.id === alertId ? updatedAlert : a));
    } catch (err) {
      alert(err.message);
    } finally {
      setAnalyzingId(null);
    }
  };

  const getIntensificationStatus = (percent) => {
    if (percent < 10) return { label: 'Low', class: 'status-low' };
    if (percent < 30) return { label: 'Moderate', class: 'status-moderate' };
    if (percent < 60) return { label: 'High', class: 'status-high' };
    return { label: 'Severe', class: 'status-severe' };
  };

  const totalReports = reports.length;
  const avgDensity = totalReports > 0 
    ? (reports.reduce((sum, r) => sum + r.density_index, 0) / totalReports).toFixed(1)
    : 0;
  const totalObjectsFound = reports.reduce((sum, r) => sum + r.total_objects, 0);

  // Latest Alert with AI analysis for the "Action" card
  const actionableAlert = alerts.find(a => a.ai_analysis);

  return (
    <div className="layout-grid" style={{ gridTemplateColumns: '1fr', gap: '24px' }}>
      
      {/* Top Section: Dashboard Summary & Action Center */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 450px', gap: '24px', alignItems: 'stretch' }}>
        
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div className="stats-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginBottom: 0 }}>
            <div className="stat-card">
              <div className="stat-value">{totalReports}</div>
              <div className="stat-label">Total Inferences Logged</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{avgDensity}%</div>
              <div className="stat-label">Average System Density Index</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{totalObjectsFound}</div>
              <div className="stat-label">Total Objects Detected</div>
            </div>
          </div>

          {/* Alerts Container (Scrollable list) */}
          <div className="section-card alerts-panel">
            <div className="section-header" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div className="section-icon alerts">🚨</div>
                <div className="section-title">System Alert Feed</div>
              </div>
            </div>
            <div className="section-body" style={{ padding: '12px', maxHeight: '400px', overflowY: 'auto' }}>
              {alerts.length === 0 ? (
                <div className="results-placeholder" style={{padding: '40px'}}>
                  <div className="placeholder-title" style={{fontSize:'12px'}}>No active alerts detected</div>
                </div>
              ) : (
                <div className="alerts-list">
                  {alerts.map(alert => (
                    <div key={alert.id} className={`alert-item ${alert.alert_type.toLowerCase()}`}>
                      <div className="alert-badge">{alert.alert_type}</div>
                      <div className="alert-content">
                        <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start'}}>
                          <div>
                            <strong>{alert.location}</strong>: {alert.message}
                            <div className="alert-time">{new Date(alert.timestamp).toLocaleString()}</div>
                          </div>
                          {!alert.ai_analysis && (
                            <button 
                              className="btn btn-secondary ai-btn" 
                              onClick={() => handleAnalyze(alert.id)}
                              disabled={analyzingId === alert.id}
                            >
                              {analyzingId === alert.id ? '🧠...' : '✨ AI'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Actionable Report Card */}
        <div className="section-card action-card">
          <div className="action-header">
            <div className="action-tag">URGENT ADVISORY</div>
            <h1 className="action-headline">TAKE ACTION</h1>
          </div>
          <div className="section-body">
            {!actionableAlert ? (
              <div className="action-placeholder">
                <div className="ai-brain-icon">🧠</div>
                <p>Generate an AI Report from the alert feed to see actionable insights here.</p>
              </div>
            ) : (
              <div className="action-content">
                <div className="action-meta">
                  <span className="location-tag">{actionableAlert.location}</span>
                  <span className="time-tag">{new Date(actionableAlert.timestamp).toLocaleTimeString()}</span>
                </div>
                <div className="ai-report-box">
                  <div className="ai-badge">🤖 AI INTELLIGENCE VERDICT</div>
                  <p className="ai-text">{actionableAlert.ai_analysis}</p>
                </div>
                <div className="action-footer">
                  <div className="footer-title">Recommended Dispatch</div>
                  <div className="dispatch-msg">Deploy field units to {actionableAlert.location} immediately for mitigation.</div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="error-message">
          <span>⚠️ System Alert: {error}</span>
          <button onClick={fetchData} className="btn btn-secondary" style={{marginLeft: 'auto'}}>Retry Connection</button>
        </div>
      )}

      {/* Monitoring Logs Table */}
      <div style={{ display: 'grid', gridTemplateColumns: selectedReport ? '1fr 400px' : '1fr', gap: '24px', alignItems: 'start' }} className="dashboard-content">
        <div className="section-card">
          <div className="section-header" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div className="section-icon results">📋</div>
              <div className="section-title">Central Monitoring Logs</div>
            </div>
            <button onClick={fetchData} className="btn btn-secondary" style={{ padding: '8px 12px', fontSize: '11px' }}>
              🔄 Refresh
            </button>
          </div>
          <div className="section-body" style={{ padding: 0, overflowX: 'auto' }}>
            {loading && reports.length === 0 ? (
              <div className="loading-overlay" style={{ position: 'relative', height: '200px', background: 'transparent' }}>
                <div className="spinner" />
                <div className="loading-text">Fetching Records...</div>
              </div>
            ) : reports.length === 0 ? (
              <div className="results-placeholder">
                <span className="placeholder-icon">📡</span>
                <div className="placeholder-title">Awaiting Mobile Transmissions</div>
              </div>
            ) : (
              <table className="detections-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Location</th>
                    <th>Density</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((report) => {
                    const status = getIntensificationStatus(report.density_index);
                    return (
                      <tr key={report.id} style={{ background: selectedReport?.id === report.id ? '#f1f5f9' : 'transparent' }}>
                        <td style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                          {new Date(report.timestamp).toLocaleString()}
                        </td>
                        <td>
                          <strong>{report.location || 'Unknown'}</strong>
                        </td>
                        <td>
                          <span className={`stat-badge ${status.class}`}>
                            {report.density_index}%
                          </span>
                        </td>
                        <td>
                          <button 
                            className="btn btn-secondary" 
                            style={{ padding: '4px 8px', fontSize: '10px' }}
                            onClick={() => setSelectedReport(report)}
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {selectedReport && (
          <div className="section-card detail-sidebar">
            <div className="section-header" style={{ justifyContent: 'space-between' }}>
              <div className="section-title">Evidence Review</div>
              <button className="btn btn-secondary" style={{ padding: '4px 8px', border: 'none' }} onClick={() => setSelectedReport(null)}>✕</button>
            </div>
            <div className="section-body">
              <div className="annotated-image-wrapper">
                <img src={`http://${BACKEND_HOST}:8000${selectedReport.annotated_image}`} alt="Evidence" className="annotated-image" />
              </div>
              <div className="annotated-image-wrapper">
                <img src={`http://${BACKEND_HOST}:8000${selectedReport.mask_image}`} alt="Mask" className="annotated-image" style={{ filter: 'invert(1)' }} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function MobilePortal() {
  const [submitFile, setSubmitFile] = useState(null);
  const [submitPreview, setSubmitPreview] = useState(null);
  const [submitLocation, setSubmitLocation] = useState('');
  const [submitDevice, setSubmitDevice] = useState('Mobile-Agent');
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(null);
  const [error, setError] = useState(null);
  const fileInputRef = useRef(null);

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setSubmitFile(file);
      setSubmitPreview(URL.createObjectURL(file));
      setSubmitSuccess(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!submitFile) return;
    setSubmitting(true);
    setError(null);
    const formData = new FormData();
    formData.append('image', submitFile);
    formData.append('location', submitLocation);
    formData.append('source_device', submitDevice);
    try {
      const res = await fetch(API_INGEST_URL, { method: 'POST', body: formData });
      if (!res.ok) throw new Error(`Submission failed (${res.status})`);
      const data = await res.json();
      setSubmitSuccess(`Transmitted! Density: ${data.density_index}%`);
      setSubmitFile(null);
      setSubmitPreview(null);
      setSubmitLocation('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mobile-portal">
      <div className="section-card mobile-card">
        <div className="section-header">
          <div className="section-icon upload">📱</div>
          <div className="section-title">Field Data Transmission</div>
        </div>
        <div className="section-body">
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>Field Image</label>
              <input type="file" accept="image/*" ref={fileInputRef} onChange={handleFileChange} className="file-input" />
              {submitPreview && <img src={submitPreview} alt="Preview" className="preview-img-mobile" />}
            </div>
            <div className="form-group">
              <label>Location Description</label>
              <input type="text" value={submitLocation} onChange={(e) => setSubmitLocation(e.target.value)} placeholder="e.g. Sector 7" className="text-input" />
            </div>
            {error && <div className="error-message">⚠️ {error}</div>}
            {submitSuccess && <div className="success-message">✅ {submitSuccess}</div>}
            <button type="submit" className="btn btn-primary submit-btn" disabled={!submitFile || submitting}>
              {submitting ? 'Transmitting...' : 'Transmit to HQ'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function Navigation() {
  const location = useLocation();
  const isMobilePortal = location.pathname === '/submit';

  return (
    <header className="header">
      <div className="header-brand">
        <div className="header-title">{isMobilePortal ? 'Mobile Submission Portal' : 'Waste Analytics Dashboard'}</div>
      </div>
    </header>
  );
}

function App() {
  return (
    <BrowserRouter>
      <div className="app">
        <Navigation />
        <main className="main-content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/submit" element={<MobilePortal />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;
