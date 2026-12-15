// Material types and data for ZimEstimate
// Zimbabwe-specific construction materials with local pricing

import { getCsvDerivedPrice } from '@/lib/boq/csvPricing';
import {
    getVerifiedPrice,
    VERIFIED_PRICES_CHECKED_ON,
    VERIFIED_SUPPLIER_ID,
} from '@/lib/pricing/verifiedPrices';
import { waterTankMaterials } from '@/lib/catalog/waterTanks';

export interface Material {
    id: string;
    name: string;
    category: MaterialCategory;
    subcategory: string;
    unit: string;
    specifications?: string;
    milestones: string[]; // Which milestones use this material
    /** Added by an admin (material_catalog), not built in. */
    custom?: boolean;
    /** Hidden by an admin from public lists and pickers. */
    hidden?: boolean;
}

export interface MaterialPrice {
    materialId: string;
    supplierId: string;
    priceUsd: number;
    priceZwg: number;
    lastUpdated: string;
    inStock: boolean;
}

const REFERENCE_SUPPLIER_ID = 'sup-reference';

export interface Supplier {
    id: string;
    name: string;
    location: string;
    phone: string;
    email?: string;
    website?: string;
    isTrusted: boolean;
    rating: number; // 1-5
    deliveryAreas: string[];
    specialties: MaterialCategory[];
}

export type MaterialCategory =
    | 'bricks'
    | 'cement'
    | 'sand'
    | 'aggregates'
    | 'steel'
    | 'roofing'
    | 'timber'
    | 'electrical'
    | 'plumbing'
    | 'finishes'
    | 'hardware'
    | 'labor';

// Category metadata
export const categoryInfo: Record<MaterialCategory, { label: string; icon: string }> = {
    bricks: { label: 'Bricks & Blocks', icon: 'Cube' },
    cement: { label: 'Cement', icon: 'Package' },
    sand: { label: 'Sand', icon: 'Drop' },
    aggregates: { label: 'Aggregates', icon: 'Stack' },
    steel: { label: 'Steel & Rebar', icon: 'Barbell' },
    roofing: { label: 'Roofing', icon: 'HouseSimple' },
    timber: { label: 'Timber', icon: 'Tree' },
    electrical: { label: 'Electrical', icon: 'Lightning' },
    plumbing: { label: 'Plumbing', icon: 'Drop' },
    finishes: { label: 'Finishes', icon: 'PaintBrush' },
    hardware: { label: 'Hardware', icon: 'Wrench' },
    labor: { label: 'Labour & services', icon: 'UserCircle' },
};

// Master material database
export const materials: Material[] = [
    // BRICKS & BLOCKS
    { id: 'brick-common', name: 'Common Cement Brick', category: 'bricks', subcategory: 'Cement Bricks', unit: 'each', milestones: ['substructure', 'superstructure'] },
    // Priced and quantified per brick, like every other brick and block here.
    // These two were the only masonry units declared 'per 1000' while the BOQ
    // generator counts individual bricks and labels the line 'each', so a
    // face-brick wall was costed at the per-thousand rate for every single
    // brick — a 1000x overstatement on the largest line in the BOQ.
    { id: 'brick-face-red', name: 'Face Brick (Red)', category: 'bricks', subcategory: 'Face Bricks', unit: 'each', specifications: 'Standard red face brick', milestones: ['superstructure'] },
    { id: 'brick-face-brown', name: 'Face Brick (Brown)', category: 'bricks', subcategory: 'Face Bricks', unit: 'each', specifications: 'Brown mottled face brick', milestones: ['superstructure'] },
    { id: 'block-6inch', name: 'Hollow Block 6"', category: 'bricks', subcategory: 'Blocks', unit: 'each', specifications: '150mm hollow concrete block', milestones: ['substructure', 'superstructure', 'exterior'] },
    { id: 'block-8inch', name: 'Hollow Block 8"', category: 'bricks', subcategory: 'Blocks', unit: 'each', specifications: '200mm hollow concrete block', milestones: ['substructure', 'superstructure', 'exterior'] },
    { id: 'durawall-panel', name: 'Durawall Panel', category: 'bricks', subcategory: 'Precast', unit: 'each', specifications: '2.4m precast concrete panel', milestones: ['exterior'] },
    { id: 'farm-brick', name: 'Farm Brick (Common)', category: 'bricks', subcategory: 'Farm Bricks', unit: 'each', specifications: 'Standard farm bricks', milestones: ['substructure', 'superstructure'] },
    { id: 'window-sill-brick', name: 'Window Sill (Brick)', category: 'finishes', subcategory: 'Windows', unit: 'per meter', specifications: 'Brick on edge sill', milestones: ['finishing'] },

    // CEMENT
    { id: 'cement-325', name: 'Standard Cement 32.5N', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'PPC/Lafarge 32.5N', milestones: ['substructure', 'superstructure', 'finishing', 'exterior'] },
    { id: 'cement-425', name: 'Rapid Cement 42.5R', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'PPC/Lafarge 42.5R rapid setting', milestones: ['substructure', 'superstructure'] },
    { id: 'cement-white', name: 'White Cement', category: 'cement', subcategory: 'Specialty', unit: 'per 25kg bag', specifications: 'For white plastering and tiles', milestones: ['finishing'] },
    { id: 'cement-ppc-unicem-325r', name: 'PPC Unicem 32.5R', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'PPC Zimbabwe 32.5R', milestones: ['substructure', 'superstructure', 'finishing', 'exterior'] },
    { id: 'cement-ppc-surecem-325r', name: 'PPC Surecem 32.5R', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'PPC Zimbabwe 32.5R', milestones: ['substructure', 'superstructure', 'finishing', 'exterior'] },
    { id: 'cement-ppc-surebuild-425r', name: 'PPC Surebuild 42.5R', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'PPC Zimbabwe 42.5R', milestones: ['substructure', 'superstructure'] },
    { id: 'cement-ppc-supercast-high-strength', name: 'PPC Supercast High-Strength', category: 'cement', subcategory: 'High Strength', unit: 'per 50kg bag', specifications: 'PPC Zimbabwe high-strength cement', milestones: ['substructure', 'superstructure'] },
    { id: 'cement-khayah-portland', name: 'Khayah Portland Cement', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'Khayah Cement (formerly Lafarge)', milestones: ['substructure', 'superstructure', 'finishing', 'exterior'] },
    { id: 'cement-khayah-mc-225', name: 'Khayah MC 22.5 (Masonry)', category: 'cement', subcategory: 'Masonry', unit: 'per 50kg bag', specifications: 'Khayah Cement masonry grade', milestones: ['finishing', 'exterior'] },
    { id: 'cement-khayah-supaset-425r', name: 'Khayah SupaSet 42.5R', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'Khayah Cement 42.5R', milestones: ['substructure', 'superstructure'] },
    { id: 'cement-khayah-watershield', name: 'Khayah WaterShield (Waterproof)', category: 'cement', subcategory: 'Specialty', unit: 'per 50kg bag', specifications: 'Khayah Cement waterproof cement', milestones: ['substructure', 'finishing', 'exterior'] },
    { id: 'cement-sino-portland-composite-325r', name: 'Sino-Zimbabwe Portland Composite 32.5R', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'Sino-Zimbabwe 32.5R', milestones: ['substructure', 'superstructure', 'finishing', 'exterior'] },
    { id: 'cement-sino-mc-225', name: 'Sino-Zimbabwe MC 22.5 (Masonry)', category: 'cement', subcategory: 'Masonry', unit: 'per 50kg bag', specifications: 'Sino-Zimbabwe masonry grade', milestones: ['finishing', 'exterior'] },
    { id: 'cement-sino-sinoma-high-strength-425r', name: 'Sino-Zimbabwe Sinoma High-Strength 42.5R', category: 'cement', subcategory: 'High Strength', unit: 'per 50kg bag', specifications: 'Sino-Zimbabwe 42.5R', milestones: ['substructure', 'superstructure'] },
    { id: 'cement-dangote-portland-325r', name: 'Dangote Portland 32.5R', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'Dangote 32.5R', milestones: ['substructure', 'superstructure', 'finishing', 'exterior'] },
    { id: 'cement-dangote-portland-425n', name: 'Dangote Portland 42.5N', category: 'cement', subcategory: 'Portland', unit: 'per 50kg bag', specifications: 'Dangote 42.5N', milestones: ['substructure', 'superstructure'] },

    // SAND
    { id: 'sand-river', name: 'River Sand (Concrete)', category: 'sand', subcategory: 'Concrete Sand', unit: 'per cube', specifications: 'Sharp river sand for concrete', milestones: ['substructure', 'superstructure', 'exterior'] },
    { id: 'sand-pit', name: 'Pit Sand (Plastering)', category: 'sand', subcategory: 'Plaster Sand', unit: 'per cube', specifications: 'Fine pit sand for plastering', milestones: ['finishing'] },
    { id: 'sand-bricks', name: 'Brick Sand', category: 'sand', subcategory: 'Mortar Sand', unit: 'per cube', specifications: 'Medium sand for brick laying', milestones: ['substructure', 'superstructure'] },

    // AGGREGATES
    { id: 'stone-19mm', name: 'Crushed Stone 19mm', category: 'aggregates', subcategory: 'Crushed Stone', unit: 'per cube', specifications: '19mm aggregate for concrete', milestones: ['substructure'] },
    { id: 'stone-13mm', name: 'Crushed Stone 13mm', category: 'aggregates', subcategory: 'Crushed Stone', unit: 'per cube', specifications: '13mm aggregate for slabs', milestones: ['substructure', 'finishing'] },

    // STEEL & REBAR
    { id: 'rebar-10', name: 'Rebar Y10 (6m)', category: 'steel', subcategory: 'Reinforcement', unit: 'per length', specifications: '10mm deformed bar, 6m length', milestones: ['substructure', 'superstructure'] },
    { id: 'rebar-12', name: 'Rebar Y12 (6m)', category: 'steel', subcategory: 'Reinforcement', unit: 'per length', specifications: '12mm deformed bar, 6m length', milestones: ['substructure', 'superstructure'] },
    { id: 'rebar-16', name: 'Rebar Y16 (6m)', category: 'steel', subcategory: 'Reinforcement', unit: 'per length', specifications: '16mm deformed bar, 6m length', milestones: ['substructure'] },
    { id: 'mesh-ref193', name: 'Mesh Ref 193', category: 'steel', subcategory: 'Mesh', unit: 'per sheet', specifications: '2.4m x 6m welded mesh', milestones: ['substructure'] },
    { id: 'lintel-230', name: 'Precast Lintel 230mm', category: 'steel', subcategory: 'Precast', unit: 'each', specifications: 'Precast reinforced concrete lintel for a one-brick wall', milestones: ['superstructure'] },
    { id: 'lintel-115', name: 'Precast Lintel 115mm', category: 'steel', subcategory: 'Precast', unit: 'each', specifications: 'Precast reinforced concrete lintel for a half-brick wall', milestones: ['superstructure'] },
    { id: 'bindwire', name: 'Binding Wire', category: 'steel', subcategory: 'Accessories', unit: 'per kg', specifications: '1.6mm annealed wire', milestones: ['substructure', 'superstructure'] },

    // ROOFING
    { id: 'ibr-04-3m', name: 'IBR Sheet 0.4mm (3m)', category: 'roofing', subcategory: 'IBR Sheets', unit: 'per sheet', specifications: '0.4mm galvanized IBR, 3m length', milestones: ['roofing'] },
    { id: 'ibr-05-3m', name: 'IBR Sheet 0.5mm (3m)', category: 'roofing', subcategory: 'IBR Sheets', unit: 'per sheet', specifications: '0.5mm galvanized IBR, 3m length', milestones: ['roofing'] },
    { id: 'ibr-chromadek-04-36m', name: 'Chromadek IBR 0.4mm (3.6m)', category: 'roofing', subcategory: 'Painted IBR', unit: 'per sheet', specifications: 'Pre-painted 0.4mm IBR, 686mm cover width', milestones: ['roofing'] },
    { id: 'corrugated-36m', name: 'Corrugated Steel Sheet (3.6m)', category: 'roofing', subcategory: 'Corrugated Sheets', unit: 'per sheet', specifications: 'Galvanised corrugated metal, 3.6m length', milestones: ['roofing'] },
    { id: 'qtile-04-lm', name: 'QTile 0.4mm', category: 'roofing', subcategory: 'Tile Effect Sheets', unit: 'per metre', specifications: 'Painted tile-effect metal sheet, cut to length', milestones: ['roofing'] },
    { id: 'roof-tile-concrete', name: 'Double Roman Concrete Roof Tile', category: 'roofing', subcategory: 'Concrete Tiles', unit: 'each', specifications: 'Interlocking concrete roof tile', milestones: ['roofing'] },
    { id: 'tile-fixings', name: 'Concrete Roof Tile Fixings', category: 'roofing', subcategory: 'Accessories', unit: 'per 100', specifications: 'Nails or clips to roof designer specification; quote locally', milestones: ['roofing'] },
    { id: 'tiles-harvey', name: 'Harvey Tiles', category: 'roofing', subcategory: 'Tiles', unit: 'per tile', specifications: 'Concrete roof tiles', milestones: ['roofing'] },
    { id: 'truss-steel', name: 'Steel Roof Truss', category: 'roofing', subcategory: 'Trusses', unit: 'per running meter', specifications: 'Prefabricated steel truss', milestones: ['roofing'] },
    { id: 'fascia-pvc', name: 'PVC Fascia Board', category: 'roofing', subcategory: 'Accessories', unit: 'per 6m length', specifications: '150mm PVC fascia', milestones: ['roofing'] },
    { id: 'gutter-pvc', name: 'PVC Gutter', category: 'roofing', subcategory: 'Accessories', unit: 'per 6m length', specifications: '110mm PVC half-round gutter', milestones: ['roofing'] },
    { id: 'gutter-bracket', name: 'PVC Gutter Bracket', category: 'roofing', subcategory: 'Accessories', unit: 'each', specifications: 'Bracket for half-round PVC gutter', milestones: ['roofing'] },
    { id: 'gutter-corner', name: 'PVC Gutter External Corner', category: 'roofing', subcategory: 'Accessories', unit: 'each', specifications: 'External corner for half-round PVC gutter', milestones: ['roofing'] },
    { id: 'gutter-stop-end', name: 'PVC Gutter Stop End', category: 'roofing', subcategory: 'Accessories', unit: 'each', specifications: 'Stop end for PVC gutter', milestones: ['roofing'] },
    { id: 'downpipe-pvc', name: 'PVC Downpipe 3m', category: 'roofing', subcategory: 'Accessories', unit: 'per 3m length', specifications: 'Round PVC downpipe', milestones: ['roofing'] },
    { id: 'downpipe-fittings', name: 'Downpipe Fittings Set', category: 'roofing', subcategory: 'Accessories', unit: 'per set', specifications: 'Gutter outlet, shoe, two offset bends and two downpipe brackets', milestones: ['roofing'] },

    // TIMBER
    { id: 'timber-50x76', name: 'Timber 50x76mm (Rafters)', category: 'timber', subcategory: 'Structural', unit: 'per 6m length', specifications: 'Treated pine 50x76mm', milestones: ['roofing'] },
    { id: 'timber-152x38', name: 'Timber 152x38mm (Rafters & Tie Beams)', category: 'timber', subcategory: 'Structural', unit: 'per 6m length', specifications: 'Treated pine 152x38mm beam', milestones: ['roofing'] },
    { id: 'timber-114x38', name: 'Timber 114x38mm (Wall Plate & Truss Webs)', category: 'timber', subcategory: 'Structural', unit: 'per 6m length', specifications: 'Treated pine 114x38mm', milestones: ['roofing'] },
    { id: 'timber-38x38', name: 'Timber 38x38mm (Brandering)', category: 'timber', subcategory: 'Structural', unit: 'per 6m length', specifications: 'Treated pine 38x38mm', milestones: ['roofing'] },
    { id: 'timber-50x228', name: 'Timber 50x228mm (Beams)', category: 'timber', subcategory: 'Structural', unit: 'per 6m length', specifications: 'Treated pine 50x228mm', milestones: ['roofing'] },

    // ELECTRICAL
    { id: 'cable-25', name: 'Cable 2.5mm T&E', category: 'electrical', subcategory: 'Wiring', unit: 'per 100m roll', specifications: '2.5mm² twin & earth', milestones: ['services'] },
    { id: 'cable-4', name: 'Cable 4mm T&E', category: 'electrical', subcategory: 'Wiring', unit: 'per 100m roll', specifications: '4mm² twin & earth', milestones: ['services'] },
    { id: 'cable-6', name: 'Cable 6mm T&E', category: 'electrical', subcategory: 'Wiring', unit: 'per 100m roll', specifications: '6mm² twin & earth', milestones: ['services'] },
    { id: 'wire-6', name: 'House Wire 6mm', category: 'electrical', subcategory: 'Wiring', unit: 'per metre', specifications: '6mm² single-core house wire (red, black or green/yellow)', milestones: ['services'] },
    { id: 'flush-box-3x3', name: 'PVC Flush Box 3x3', category: 'electrical', subcategory: 'Conduit', unit: 'each', specifications: 'Wall box for a light switch', milestones: ['services'] },
    { id: 'flush-box-6x3', name: 'PVC Flush Box 6x3', category: 'electrical', subcategory: 'Conduit', unit: 'each', specifications: 'Wall box for a double socket', milestones: ['services'] },
    { id: 'earth-rod', name: 'Copper Earth Rod 1.2m', category: 'electrical', subcategory: 'Earthing', unit: 'each', specifications: '1.2m x 16mm copper earth rod', milestones: ['services'] },
    { id: 'db-8way', name: 'Distribution Board 8-Way', category: 'electrical', subcategory: 'Distribution', unit: 'each', specifications: '8-way consumer unit', milestones: ['services'] },
    { id: 'conduit-20', name: 'PVC Conduit 20mm', category: 'electrical', subcategory: 'Conduit', unit: 'per 4m length', specifications: '20mm rigid PVC conduit', milestones: ['services'] },

    // PLUMBING
    { id: 'pipe-40-pvc', name: 'PVC Pipe 40mm', category: 'plumbing', subcategory: 'Drainage', unit: 'per 6m length', specifications: '40mm PVC waste pipe', milestones: ['services'] },
    { id: 'pipe-110-pvc', name: 'PVC Pipe 110mm', category: 'plumbing', subcategory: 'Drainage', unit: 'per 6m length', specifications: '110mm PVC soil pipe', milestones: ['substructure', 'finishing'] },
    { id: 'pipe-15-copper', name: 'Copper Pipe 15mm', category: 'plumbing', subcategory: 'Water Supply', unit: 'per 5.5m length', specifications: '15mm copper pipe', milestones: ['services'] },
    { id: 'geyser-150', name: 'Geyser 150L', category: 'plumbing', subcategory: 'Hot Water', unit: 'each', specifications: '150 litre electric geyser', milestones: ['services'] },

    // FINISHES
    { id: 'paint-pva', name: 'PVA Paint (White)', category: 'finishes', subcategory: 'Paint', unit: 'per 20L', specifications: 'Interior PVA emulsion', milestones: ['finishing'] },
    { id: 'paint-acrylic', name: 'Acrylic Paint (White)', category: 'finishes', subcategory: 'Paint', unit: 'per 20L', specifications: 'Exterior acrylic paint', milestones: ['finishing'] },
    { id: 'tiles-floor-ceramic', name: 'Floor Tiles (Ceramic)', category: 'finishes', subcategory: 'Tiles', unit: 'per m²', specifications: '400x400mm ceramic floor tiles', milestones: ['finishing'] },
    { id: 'tiles-wall-ceramic', name: 'Wall Tiles (Ceramic)', category: 'finishes', subcategory: 'Tiles', unit: 'per m²', specifications: '250x400mm ceramic wall tiles', milestones: ['finishing'] },
    { id: 'tile-adhesive', name: 'Tile Adhesive', category: 'finishes', subcategory: 'Adhesives', unit: 'per 20kg bag', specifications: 'Cementitious tile adhesive', milestones: ['finishing'] },
    { id: 'grout', name: 'Tile Grout', category: 'finishes', subcategory: 'Adhesives', unit: 'per 5kg bag', specifications: 'Cementitious tile grout', milestones: ['finishing'] },

    // HARDWARE
    { id: 'nails-75', name: 'Wire Nails 75mm', category: 'hardware', subcategory: 'Fasteners', unit: 'per kg', specifications: '75mm galvanized wire nails', milestones: ['roofing', 'finishing'] },
    { id: 'nails-100', name: 'Wire Nails 100mm', category: 'hardware', subcategory: 'Fasteners', unit: 'per kg', specifications: '100mm galvanized wire nails', milestones: ['roofing', 'finishing'] },
    { id: 'screws-roof', name: 'Roof Screws', category: 'hardware', subcategory: 'Fasteners', unit: 'per 100', specifications: 'Self-drilling roof screws', milestones: ['roofing'] },
    { id: 'hinges-door', name: 'Door Hinges (Pair)', category: 'hardware', subcategory: 'Door Hardware', unit: 'per pair', specifications: '100mm butt hinges', milestones: ['finishing'] },
    { id: 'lock-mortice', name: 'Mortice Lock', category: 'hardware', subcategory: 'Door Hardware', unit: 'each', specifications: '3-lever mortice lock', milestones: ['finishing'] },

    // EXTERIOR WORKS — boundary, gates and paving. The exterior stage was
    // selectable in the wizard but generated nothing, so a build that included it
    // silently omitted the boundary wall, gates and driveway.
    { id: 'durawall-post', name: 'Durawall Post', category: 'bricks', subcategory: 'Precast', unit: 'each', specifications: 'Precast concrete slotted post', milestones: ['exterior'] },
    { id: 'gate-vehicle', name: 'Vehicle Gate (3.5m)', category: 'hardware', subcategory: 'Gates', unit: 'each', specifications: 'Steel sliding or swing vehicle gate with frame', milestones: ['exterior'] },
    { id: 'gate-pedestrian', name: 'Pedestrian Gate', category: 'hardware', subcategory: 'Gates', unit: 'each', specifications: 'Steel pedestrian gate with frame', milestones: ['exterior'] },
    { id: 'paving-brick', name: 'Paving Brick', category: 'bricks', subcategory: 'Paving', unit: 'per m²', specifications: 'Interlocking concrete paving brick', milestones: ['exterior'] },

    // FINISHING — joinery and ceilings. Needed so the finishing stage covers the
    // 25-35% of a build it represents; without these it only produced sills.
    { id: 'door-interior', name: 'Interior Door (with frame)', category: 'finishes', subcategory: 'Joinery', unit: 'each', specifications: 'Hollow-core door leaf and frame', milestones: ['finishing'] },
    { id: 'door-exterior', name: 'Exterior Door (with frame)', category: 'finishes', subcategory: 'Joinery', unit: 'each', specifications: 'Solid timber or steel door and frame', milestones: ['finishing'] },
    { id: 'window-steel', name: 'Steel Window Frame', category: 'finishes', subcategory: 'Joinery', unit: 'per m²', specifications: 'Standard steel casement window with glazing', milestones: ['finishing'] },
    { id: 'ceiling-board', name: 'Ceiling Board', category: 'finishes', subcategory: 'Ceilings', unit: 'per m²', specifications: 'PVC or gypsum ceiling board', milestones: ['finishing'] },
    { id: 'cornice', name: 'Cornice', category: 'finishes', subcategory: 'Ceilings', unit: 'per 4m length', specifications: 'Gypsum/PVC cornice', milestones: ['finishing'] },

    // NEW ADDITIONS (USER REQUESTED)
    { id: 'hardcore', name: 'Hardcore (Filling)', category: 'aggregates', subcategory: 'Filling', unit: 'per cube', specifications: 'Rubble/stones for compacting foundation', milestones: ['substructure'] },
    { id: 'brickforce', name: 'Brickforce', category: 'steel', subcategory: 'Reinforcement', unit: 'per roll', specifications: '150mm x 20m brick reinforcement', milestones: ['substructure', 'superstructure'] },
    { id: 'dpc', name: 'DPC (Damp Proof Course)', category: 'finishes', subcategory: 'Waterproofing', unit: 'per roll', specifications: '110mm / 150mm PVC DPC', milestones: ['substructure'] },
    { id: 'dpm', name: 'DPM (Damp Proof Membrane)', category: 'finishes', subcategory: 'Waterproofing', unit: 'per roll', specifications: '250 micron under-slab membrane (30m)', milestones: ['substructure'] },
    { id: 'termite-poison', name: 'Termite Poison', category: 'finishes', subcategory: 'Chemicals', unit: 'per litre', specifications: 'Soil poisoning treatment', milestones: ['substructure'] },
    { id: 'temp-cabin-6x3', name: 'Site Cabin 6x3 (Temporary)', category: 'labor', subcategory: 'Temporary Works', unit: 'each', specifications: 'Temporary cabin for storage and site guard shelter', milestones: ['substructure'] },
    { id: 'temp-toilet', name: 'Temporary Toilet Setup', category: 'labor', subcategory: 'Temporary Works', unit: 'each', specifications: 'Portable/fixed temporary toilet setup for workers', milestones: ['substructure'] },
    { id: 'water-tank-50000l', name: 'Water Tank 50,000L (Temporary)', category: 'plumbing', subcategory: 'Temporary Works', unit: 'each', specifications: 'Temporary site water tank when no municipal connection exists', milestones: ['substructure'] },
    { id: 'site-clear-level', name: 'Site Clear and Level', category: 'labor', subcategory: 'Temporary Works', unit: 'lot', specifications: 'Clearing vegetation, rubble, and level preparation before works', milestones: ['substructure'] },

    // LABOR & SERVICES
    { id: 'labor-builder', name: 'Builder (Daily Rate)', category: 'labor', subcategory: 'Labor', unit: 'per day', specifications: 'Skilled builder daily rate', milestones: ['substructure', 'superstructure', 'finishing'] },
    { id: 'labor-assistant', name: 'General Hand (Daily Rate)', category: 'labor', subcategory: 'Labor', unit: 'per day', specifications: 'General assistant daily rate', milestones: ['substructure', 'superstructure', 'finishing'] },
    { id: 'labor-foreman', name: 'Foreman (Daily Rate)', category: 'labor', subcategory: 'Labor', unit: 'per day', specifications: 'Site foreman supervision', milestones: ['substructure', 'superstructure'] },
    { id: 'service-food', name: 'Builder\'s Food Allowance', category: 'labor', subcategory: 'Services', unit: 'per day', specifications: 'Daily food allowance per person', milestones: ['substructure', 'superstructure', 'finishing'] },
    { id: 'service-transport', name: 'Transport/Logistics', category: 'labor', subcategory: 'Services', unit: 'per trip', specifications: 'Material transport trip', milestones: ['substructure', 'superstructure'] },

    // Added 2026-10-18 when a BOQ audit found whole trades missing from the
    // house estimate: sanitaryware, wiring accessories, glazing, kitchen units
    // and roof fittings. Prices are in materialPrices below, with sources.
    { id: 'wc-suite-cc', name: 'Close-Coupled WC Suite', category: 'plumbing', subcategory: 'Sanitaryware', unit: 'each', specifications: 'Pan, cistern and seat', milestones: ['services'] },
    { id: 'basin-pedestal', name: 'Wash Basin & Pedestal', category: 'plumbing', subcategory: 'Sanitaryware', unit: 'each', specifications: 'Ceramic basin on pedestal', milestones: ['services'] },
    { id: 'bath-skirted', name: 'Bath (Skirted)', category: 'plumbing', subcategory: 'Sanitaryware', unit: 'each', specifications: '1.7m skirted bath', milestones: ['services'] },
    { id: 'shower-mixer', name: 'Shower Mixer Set', category: 'plumbing', subcategory: 'Tapware', unit: 'each', specifications: 'Shower mixer with head', milestones: ['services'] },
    { id: 'mixer-basin', name: 'Basin Mixer', category: 'plumbing', subcategory: 'Tapware', unit: 'each', specifications: 'Single-lever basin mixer', milestones: ['services'] },
    { id: 'mixer-bath', name: 'Bath Mixer with Hand Shower', category: 'plumbing', subcategory: 'Tapware', unit: 'each', specifications: 'Bath mixer and hose', milestones: ['services'] },
    { id: 'mixer-sink', name: 'Sink Mixer', category: 'plumbing', subcategory: 'Tapware', unit: 'each', specifications: 'Kitchen sink mixer', milestones: ['services'] },
    { id: 'sink-kitchen', name: 'Kitchen Sink (Single Bowl)', category: 'plumbing', subcategory: 'Sanitaryware', unit: 'each', specifications: 'Single-bowl sink', milestones: ['services'] },
    { id: 'tap-garden', name: 'Garden Tap 20mm', category: 'plumbing', subcategory: 'Tapware', unit: 'each', specifications: '20mm bib tap', milestones: ['services'] },
    { id: 'stopcock-15', name: 'Stopcock 15mm', category: 'plumbing', subcategory: 'Fittings', unit: 'each', specifications: 'Main water shut-off', milestones: ['services'] },
    { id: 'copper-fitting-15', name: 'Copper Fitting 15mm', category: 'plumbing', subcategory: 'Fittings', unit: 'each', specifications: 'Elbows and tees, 15mm capillary', milestones: ['services'] },
    { id: 'gully-110', name: 'Gully Trap 110mm', category: 'plumbing', subcategory: 'Drainage', unit: 'each', specifications: '110mm PVC gully', milestones: ['services'] },
    { id: 'socket-double', name: 'Double Socket 13A', category: 'electrical', subcategory: 'Accessories', unit: 'each', specifications: '13A 2-gang flush socket', milestones: ['services'] },
    { id: 'switch-1g', name: 'Light Switch 1-Gang', category: 'electrical', subcategory: 'Accessories', unit: 'each', specifications: '10A 1-gang switch', milestones: ['services'] },
    { id: 'light-led-4ft', name: 'LED Light Fitting 4ft', category: 'electrical', subcategory: 'Lighting', unit: 'each', specifications: 'Single 4ft LED fitting', milestones: ['services'] },
    { id: 'mcb-sp', name: 'Circuit Breaker (MCB)', category: 'electrical', subcategory: 'Protection', unit: 'each', specifications: 'Single-pole MCB', milestones: ['services'] },
    { id: 'cable-15', name: 'House Wire 1.5mm', category: 'electrical', subcategory: 'Wiring', unit: 'per 100m roll', specifications: '1.5mm single core, for lighting', milestones: ['services'] },
    { id: 'glass-4mm', name: 'Clear Glass 4mm', category: 'finishes', subcategory: 'Glazing', unit: 'per m²', specifications: '4mm clear float glass, cut to size', milestones: ['finishing'] },
    { id: 'burglar-bars', name: 'Burglar Bars', category: 'hardware', subcategory: 'Security', unit: 'per window', specifications: 'Steel burglar bars, made to fit', milestones: ['finishing'] },
    { id: 'kitchen-units', name: 'Kitchen Units', category: 'finishes', subcategory: 'Joinery', unit: 'per metre', specifications: 'Laminate base and wall units with worktop and sink', milestones: ['finishing'] },
    { id: 'ridge-ibr', name: 'IBR Ridge Capping 2.4m', category: 'roofing', subcategory: 'Accessories', unit: 'each', specifications: '0.4mm roll-top ridge, 2.4m', milestones: ['roofing'] },
    { id: 'hoop-iron', name: 'Hoop Iron Strap', category: 'roofing', subcategory: 'Accessories', unit: 'each', specifications: 'Ties the roof timbers to the walls', milestones: ['roofing'] },
    // Water tanks by type (vertical, slimline, underground, cone-bottom) and
    // size, from catalog/waterTanks.json. Unpriced: see UNVERIFIED_NOTES.
    ...waterTankMaterials,
];

// Price sources. Not suppliers anyone can call: earlier versions listed real
// businesses (Halsteds, Baines, PPC, Radar, ZimSteel) with phone numbers,
// star ratings and prices none of them gave us, plus an invented hardware
// store that "supplied" labour rates. Real suppliers come from the
// suppliers table, once they register (src/app/supplier/register).
export const suppliers: Supplier[] = [
    {
        // Prices read from live supplier listings — see verifiedPrices.ts.
        // Shown as a market check rather than under the shops' names.
        id: VERIFIED_SUPPLIER_ID,
        name: `Harare market price · checked ${VERIFIED_PRICES_CHECKED_ON}`,
        location: 'Harare',
        phone: '',
        isTrusted: true,
        rating: 0,
        deliveryAreas: ['Harare'],
        specialties: ['bricks', 'cement', 'steel', 'roofing', 'timber', 'electrical', 'plumbing', 'finishes', 'hardware'],
    },
    {
        id: 'sup-csv-baseline',
        name: 'Reference rate (2026 baseline)',
        location: 'Zimbabwe',
        phone: '',
        isTrusted: false,
        rating: 0,
        deliveryAreas: ['Nationwide'],
        specialties: ['bricks', 'cement', 'sand', 'aggregates', 'steel', 'roofing', 'timber'],
    },
    {
        // The older hand-entered estimates below, January–July 2026.
        id: REFERENCE_SUPPLIER_ID,
        name: 'Reference estimate (not a supplier quote)',
        location: 'Zimbabwe',
        phone: '',
        isTrusted: false,
        rating: 0,
        deliveryAreas: ['Nationwide'],
        specialties: ['bricks', 'cement', 'sand', 'aggregates', 'steel', 'roofing', 'timber', 'electrical', 'plumbing', 'finishes', 'hardware', 'labor'],
    },
];

// Reference prices: hand-entered 2026 estimates, used where no checked
// market price exists (see getBestPrice). Not quotes from any supplier.
export const materialPrices: MaterialPrice[] = [
    { materialId: 'brick-common', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 0.085, priceZwg: 2.55, lastUpdated: '2026-07-27', inStock: true },
    // $180/1000 quoted by the supplier, stored per brick to match the unit.
    { materialId: 'brick-face-red', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 0.18, priceZwg: 5.4, lastUpdated: '2026-01-30', inStock: true },
    // Brown face brick had no price at all, so getBestPrice returned undefined
    // and every brown-brick line silently costed $0. $450/1000 (Botswana face
    // brick, Harare marketplace) expressed per brick.
    { materialId: 'brick-face-brown', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 0.45, priceZwg: 13.5, lastUpdated: '2026-01-30', inStock: true },
    { materialId: 'cement-325', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 10, priceZwg: 300, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'cement-425', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 12, priceZwg: 360, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'sand-river', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 45, priceZwg: 1350, lastUpdated: '2026-01-29', inStock: true },
    { materialId: 'sand-pit', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 35, priceZwg: 1050, lastUpdated: '2026-01-29', inStock: true },
    { materialId: 'stone-19mm', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 55, priceZwg: 1650, lastUpdated: '2026-01-28', inStock: true },
    { materialId: 'rebar-12', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 7.80, priceZwg: 234, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'ibr-04-3m', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 18, priceZwg: 540, lastUpdated: '2026-01-30', inStock: true },
    { materialId: 'ibr-05-3m', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 22, priceZwg: 660, lastUpdated: '2026-01-30', inStock: true },
    // Zimbabwe supplier listings checked 2026-10-13. Reference prices; verify
    // branch, colour, gauge, delivery and length before ordering.
    { materialId: 'ibr-chromadek-04-36m', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 28.41, priceZwg: 852.30, lastUpdated: '2026-10-13', inStock: true },
    { materialId: 'corrugated-36m', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 14, priceZwg: 420, lastUpdated: '2026-10-13', inStock: true },
    { materialId: 'qtile-04-lm', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 6, priceZwg: 180, lastUpdated: '2026-10-13', inStock: true },
    { materialId: 'roof-tile-concrete', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 0.85, priceZwg: 25.50, lastUpdated: '2026-10-13', inStock: true },
    { materialId: 'cable-25', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 85, priceZwg: 2550, lastUpdated: '2026-01-29', inStock: true },
    { materialId: 'db-8way', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 65, priceZwg: 1950, lastUpdated: '2026-01-29', inStock: true },
    { materialId: 'paint-pva', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 35, priceZwg: 1050, lastUpdated: '2026-01-28', inStock: true },
    { materialId: 'tiles-floor-ceramic', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 12, priceZwg: 360, lastUpdated: '2026-01-27', inStock: true },
    { materialId: 'farm-brick', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 0.045, priceZwg: 1.35, lastUpdated: '2026-07-27', inStock: true },
    { materialId: 'window-sill-brick', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 5.0, priceZwg: 150, lastUpdated: '2026-02-07', inStock: true },
    // NEW PRICES
    { materialId: 'hardcore', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 25, priceZwg: 750, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'brickforce', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 3.50, priceZwg: 105, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'dpc', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 5, priceZwg: 150, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'dpm', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 15, priceZwg: 450, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'termite-poison', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 12, priceZwg: 360, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'temp-cabin-6x3', supplierId: 'sup-csv-baseline', priceUsd: 350, priceZwg: 10500, lastUpdated: '2026-02-18', inStock: true },
    { materialId: 'temp-toilet', supplierId: 'sup-csv-baseline', priceUsd: 180, priceZwg: 5400, lastUpdated: '2026-02-18', inStock: true },
    { materialId: 'water-tank-50000l', supplierId: 'sup-csv-baseline', priceUsd: 550, priceZwg: 16500, lastUpdated: '2026-02-18', inStock: true },
    { materialId: 'site-clear-level', supplierId: 'sup-csv-baseline', priceUsd: 250, priceZwg: 7500, lastUpdated: '2026-02-18', inStock: true },
    // LABOR PRICES (Estimated averages)
    { materialId: 'labor-builder', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 25, priceZwg: 750, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'labor-assistant', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 10, priceZwg: 300, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'labor-foreman', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 40, priceZwg: 1200, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'service-food', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 5, priceZwg: 150, lastUpdated: '2026-01-31', inStock: true },
    { materialId: 'service-transport', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 50, priceZwg: 1500, lastUpdated: '2026-01-31', inStock: true },

    // Roof screws are generated into every roofing BOQ but had no price in
    // either this list or the CSV-derived pricing map, so they costed at $0.
    // 2026 Zimbabwe market estimate; replace with scraped supplier data.
    { materialId: 'screws-roof', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 12, priceZwg: 360, lastUpdated: '2026-07-27', inStock: true },

    // Finishing materials. PVA/acrylic reflect Harare retail (20L PVA listed
    // around $38-42); the rest are 2026 market estimates pending scraped data.
    { materialId: 'paint-acrylic', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 55, priceZwg: 1650, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'tiles-wall-ceramic', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 11, priceZwg: 330, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'tile-adhesive', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 9, priceZwg: 270, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'grout', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 6, priceZwg: 180, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'conduit-20', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 2.50, priceZwg: 75, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'pipe-40-pvc', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 8, priceZwg: 240, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'pipe-110-pvc', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 16, priceZwg: 480, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'pipe-15-copper', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 22, priceZwg: 660, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'geyser-150', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 280, priceZwg: 8400, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'door-interior', supplierId: 'sup-csv-baseline', priceUsd: 85, priceZwg: 2550, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'door-exterior', supplierId: 'sup-csv-baseline', priceUsd: 150, priceZwg: 4500, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'window-steel', supplierId: 'sup-csv-baseline', priceUsd: 60, priceZwg: 1800, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'ceiling-board', supplierId: 'sup-csv-baseline', priceUsd: 8, priceZwg: 240, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'cornice', supplierId: 'sup-csv-baseline', priceUsd: 4, priceZwg: 120, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'hinges-door', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 4, priceZwg: 120, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'lock-mortice', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 14, priceZwg: 420, lastUpdated: '2026-07-29', inStock: true },

    // Exterior works. durawall-panel was in the catalogue from the start but had
    // no price in either this list or the CSV map. 2026 Zimbabwe market
    // estimates; replace with scraped supplier data.
    { materialId: 'durawall-panel', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 12, priceZwg: 360, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'durawall-post', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 14, priceZwg: 420, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'gate-vehicle', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 450, priceZwg: 13500, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'gate-pedestrian', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 120, priceZwg: 3600, lastUpdated: '2026-07-29', inStock: true },
    { materialId: 'paving-brick', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 14, priceZwg: 420, lastUpdated: '2026-07-29', inStock: true },

    // Trades the house estimate had left out (BOQ audit, 2026-10-18). ZBMS
    // prices read from its online store that day; the rest from the named
    // Harare listing or the Propzone 2026 Harare cost model, as noted.
    // Close-coupled suites at ZBMS: $70, $80, $101.90, $200.72, $236.57 — median.
    { materialId: 'wc-suite-cc', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 101.9, priceZwg: 3057, lastUpdated: '2026-10-18', inStock: true },
    // Bathroom Boutique Harare: Crescent basin $34.99 + universal pedestal $24.28.
    { materialId: 'basin-pedestal', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 59.27, priceZwg: 1778, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: Wirquin skirted bath.
    { materialId: 'bath-skirted', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 114.82, priceZwg: 3445, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: Mes Onex shower.
    { materialId: 'shower-mixer', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 76.66, priceZwg: 2300, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: HC House Proud single-lever basin mixer.
    { materialId: 'mixer-basin', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 28.98, priceZwg: 869, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: HC bath mixer with hose.
    { materialId: 'mixer-bath', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 50.78, priceZwg: 1523, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: MJ 9123 mixer.
    { materialId: 'mixer-sink', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 34.81, priceZwg: 1044, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: Wirquin Espace single sink.
    { materialId: 'sink-kitchen', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 30.24, priceZwg: 907, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: 20mm garden tap.
    { materialId: 'tap-garden', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 18.54, priceZwg: 556, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: Cobra 15mm stopcock.
    { materialId: 'stopcock-15', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 15.13, priceZwg: 454, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS 15mm elbows: $0.54, $1.00, $1.29, $1.76 — median.
    { materialId: 'copper-fitting-15', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 1.15, priceZwg: 35, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: 110mm gully.
    { materialId: 'gully-110', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 5.6, priceZwg: 168, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: MK 13A 2-gang flush socket.
    { materialId: 'socket-double', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 7.76, priceZwg: 233, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: MK 10A 1-gang switch.
    { materialId: 'switch-1g', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 1.78, priceZwg: 53, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: 4ft single LED fitting.
    { materialId: 'light-led-4ft', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 12.24, priceZwg: 367, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: Schneider single-pole MCBs, $4.43–4.75.
    { materialId: 'mcb-sp', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 4.43, priceZwg: 133, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS 1.5mm house wire, 100 m: $18, $24, $24, $32.33 — median.
    { materialId: 'cable-15', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 24, priceZwg: 720, lastUpdated: '2026-10-18', inStock: true },
    // Halsteds lists clear glass at $5.60–9.60 per m² by branch — midpoint.
    { materialId: 'glass-4mm', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 7.6, priceZwg: 228, lastUpdated: '2026-10-18', inStock: true },
    // Propzone 2026 Harare model: burglar bars $40–70 a window — midpoint.
    { materialId: 'burglar-bars', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 55, priceZwg: 1650, lastUpdated: '2026-10-18', inStock: true },
    // Propzone 2026 Harare model: about 3 m of base and 2.5 m of wall units
    // with worktop, sink and fitting, $3,500–5,500. Less the labour the BOQ
    // adds by percentage, about $545 a metre for the units themselves.
    { materialId: 'kitchen-units', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 545, priceZwg: 16350, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: IBR roll-top ridge, 2.4 m.
    { materialId: 'ridge-ibr', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 10, priceZwg: 300, lastUpdated: '2026-10-18', inStock: true },
    // ZBMS: hoop iron strap / wall tie.
    { materialId: 'hoop-iron', supplierId: REFERENCE_SUPPLIER_ID, priceUsd: 4, priceZwg: 120, lastUpdated: '2026-10-18', inStock: true },
];

// Helper functions
export function getMaterialById(id: string): Material | undefined {
    return materials.find((m) => m.id === id);
}

export function getSupplierById(id: string): Supplier | undefined {
    return suppliers.find((s) => s.id === id);
}

export function getPricesForMaterial(materialId: string): (MaterialPrice & { supplier: Supplier })[] {
    const verified = getVerifiedPrice(materialId);
    return [...(verified ? [verified] : []), ...materialPrices]
        .filter((p) => p.materialId === materialId)
        .map((p) => ({
            ...p,
            supplier: getSupplierById(p.supplierId)!,
        }))
        .filter((p) => p.supplier)
        .sort((a, b) => a.priceUsd - b.priceUsd);
}

export function getBestPrice(materialId: string): MaterialPrice | undefined {
    // A price checked against live supplier stores wins over the older
    // baseline tables, which were dated January–February 2026.
    const verified = getVerifiedPrice(materialId);
    if (verified) return verified;

    const csvPrice = getCsvDerivedPrice(materialId);
    if (csvPrice) {
        return csvPrice;
    }

    const prices = materialPrices.filter((p) => p.materialId === materialId && p.inStock);
    return prices.sort((a, b) => a.priceUsd - b.priceUsd)[0];
}

export function getMaterialsByCategory(category: MaterialCategory): Material[] {
    return materials.filter((m) => m.category === category);
}

export function getMaterialsByMilestone(milestone: string): Material[] {
    return materials.filter((m) => m.milestones.includes(milestone));
}

export function searchMaterials(query: string): Material[] {
    const lowerQuery = query.toLowerCase();
    return materials.filter(
        (m) =>
            m.name.toLowerCase().includes(lowerQuery) ||
            m.category.toLowerCase().includes(lowerQuery) ||
            m.subcategory.toLowerCase().includes(lowerQuery) ||
            m.specifications?.toLowerCase().includes(lowerQuery)
    );
}

export function getTrustedSuppliers(): Supplier[] {
    return suppliers.filter((s) => s.isTrusted);
}
