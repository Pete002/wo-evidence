/* Work Order Evidence app - configuration.
   Edit this file to change sites, limits or the Microsoft 365 connection. */
window.WO = window.WO || {};

WO.config = {
  appName: 'WO Evidence',
  version: '0.1.7',
  orgName: 'WaterNSW',

  // Sites: code is used in file names, folder maps to the repository folder for later filing.
  sites: [
    { code: 'SHOAL', name: 'Shoalhaven System',          folder: '00_Shoalhaven_System' },
    { code: 'TAL',   name: 'Tallowa Dam',                folder: '01_Tallowa_Dam' },
    { code: 'BPL',   name: 'Bendeela Pipeline',          folder: '02_Bendeela_Pipeline' },
    { code: 'BEND',  name: 'Bendeela Pondage',           folder: '03_Bendeela_Pondage' },
    { code: 'KPL',   name: 'Kangaroo Pipeline',          folder: '04_Kangaroo_Pipeline' },
    { code: 'FITZ',  name: 'Fitzroy Falls Reservoir',    folder: '05_Fitzroy_Falls_Reservoir' },
    { code: 'BPS',   name: 'Burrawang Pumping Station',  folder: '06_Burrawang_Pumping_Station' },
    { code: 'DEPOT', name: 'Burrawang Depot',            folder: '07_Burrawang_Depot' },
    { code: 'WINGE', name: 'Wingecarribee Reservoir',    folder: '08_Wingecarribee_Reservoir' },
    { code: 'WMC',   name: 'Wildes Meadow Canal',        folder: '09_Wildes_Meadow_Canal' },
    { code: 'FZC',   name: 'Fitzroy Canal',              folder: '10_Fitzroy_Canal' },
    { code: 'BWC',   name: 'Burrawang Canal',            folder: '11_Burrawang_Canal' },
    { code: 'GQC',   name: 'Glenquarry Cut',             folder: '12_Glenquarry_Cut' }
  ],

  photoTags: ['BEFORE', 'DURING', 'AFTER', 'ISSUE'],
  photoTagLabels: { BEFORE: 'Before', DURING: 'During', AFTER: 'After', ISSUE: 'Issue found' },

  limits: {
    maxPhotosPerPdf: 25,
    planBytes: 9500000,     // plan each PDF to this size
    hardBytes: 10000000,    // never send a PDF bigger than this (10 MB)
    reportMinPhotosHint: 5,
    wrMinPhotos: 2,
    wrMaxPhotos: 10,
    cleanupDays: 14
  },

  // Photo processing levels, tried in order until the PDF fits. Never below 1600 px.
  photoLevels: [
    { maxEdge: 1920, quality: 0.85 },
    { maxEdge: 1920, quality: 0.72 },
    { maxEdge: 1600, quality: 0.72 },
    { maxEdge: 1600, quality: 0.62 }
  ],
  scanLevel: { maxEdge: 2000, quality: 0.80 },

  trades: ['FITT', 'ELEC', 'MAINT OFF', 'CONT', 'ENG'],
  timeOptions: ['0.5 h', '1 h', '2 h', '4 h', '5 h', '6 h', '7 h', '1 day', '2+ days'],
  isolationOptions: ['None', 'Simple', 'Complex', 'Outage'],

  // Microsoft 365 automatic sending. Stays off until WaterNSW IT registers the app.
  m365: {
    enabled: false,
    clientId: '',            // from the Entra ID app registration
    tenantId: '',            // WaterNSW tenant id
    oneDriveFolder: 'Work Order Evidence'
  }
};
