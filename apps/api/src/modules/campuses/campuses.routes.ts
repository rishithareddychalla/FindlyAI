import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const campusesRouter = Router();

// Public list of active institutions and campuses for signup / landing
campusesRouter.get('/institutions', async (_req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('institutions')
      .select('id, name, slug, domain, campuses(id, name, code, city, center_lat, center_lng)')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) throw new AppError(error.message, 500, 'INSTITUTIONS_FETCH_FAILED');
    res.json({ institutions: data ?? [] });
  } catch (err) {
    next(err);
  }
});

campusesRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('campuses')
      .select('id, institution_id, name, code, address, city, country, center_lat, center_lng, timezone')
      .eq('institution_id', req.user!.institutionId)
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) throw new AppError(error.message, 500, 'CAMPUSES_FETCH_FAILED');
    res.json({ campuses: data ?? [] });
  } catch (err) {
    next(err);
  }
});

campusesRouter.get('/:id/locations', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('campus_locations')
      .select('*')
      .eq('institution_id', req.user!.institutionId)
      .eq('campus_id', req.params.id)
      .order('building_name', { ascending: true });

    if (error) throw new AppError(error.message, 500, 'LOCATIONS_FETCH_FAILED');
    res.json({ locations: data ?? [] });
  } catch (err) {
    next(err);
  }
});

campusesRouter.get('/:id/handover-locations', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('handover_locations')
      .select('*')
      .eq('institution_id', req.user!.institutionId)
      .eq('campus_id', req.params.id)
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) throw new AppError(error.message, 500, 'HANDOVER_LOCATIONS_FETCH_FAILED');
    res.json({ handoverLocations: data ?? [] });
  } catch (err) {
    next(err);
  }
});

const createLocationSchema = z.object({
  campusId: z.string().uuid(),
  buildingName: z.string().min(2).max(120),
  buildingCode: z.string().max(20).optional(),
  floor: z.string().max(40).optional(),
  roomOrArea: z.string().max(120).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  isHandoverApproved: z.boolean().optional().default(false),
});

campusesRouter.post('/locations', requireAuth, requireRole('moderator', 'admin'), async (req, res, next) => {
  try {
    const body = createLocationSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from('campus_locations')
      .insert({
        institution_id: req.user!.institutionId,
        campus_id: body.campusId,
        building_name: body.buildingName,
        building_code: body.buildingCode ?? null,
        floor: body.floor ?? null,
        room_or_area: body.roomOrArea ?? null,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        is_handover_approved: body.isHandoverApproved,
      })
      .select('*')
      .single();

    if (error) throw new AppError(error.message, 500, 'LOCATION_CREATE_FAILED');
    res.status(201).json({ location: data });
  } catch (err) {
    next(err);
  }
});
