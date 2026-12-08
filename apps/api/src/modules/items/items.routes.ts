import crypto from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { aiClient } from '../../services/aiClient.js';
import { writeAuditLog } from '../../services/audit.js';
import { decryptSensitiveText, encryptSensitiveText } from '../../utils/crypto.js';
import { validateImageMagicBytes } from '../../utils/fileValidation.js';

export const itemsRouter = Router();

const SAFE_ITEM_SELECT = `
  id, institution_id, campus_id, location_id, reporter_id, type, status, is_draft,
  title, category, description, building, specific_location,
  latitude, longitude, hide_exact_location, event_date, event_time, event_timestamp,
  color, brand, model, distinguishing_features, visible_condition, reward_info,
  finder_contact_preference, handover_preference, has_private_clues,
  ai_analysis_status, is_flagged, created_at, updated_at,
  campuses(id, name, code),
  item_images(id, storage_path, public_url, mime_type, file_size_bytes, is_primary, created_at),
  item_attributes(id, category, object_name, colors, brand, model, visible_features, shape, material, confidence, provider, analysis_status, is_simulated)
`;

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MiB
    files: 5,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new AppError(`Unsupported file type: ${file.mimetype}. Allowed: JPEG, PNG, WebP, GIF.`, 400, 'INVALID_FILE_TYPE'));
      return;
    }
    cb(null, true);
  },
});

const lostItemSchema = z.object({
  title: z.string().min(3).max(160),
  category: z.string().min(2).max(60),
  description: z.string().min(10).max(4000),
  campusId: z.string().uuid(),
  locationId: z.string().uuid().optional().nullable(),
  building: z.string().max(120).optional().nullable(),
  specificLocation: z.string().max(240).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  hideExactLocation: z.boolean().optional().default(false),
  eventDate: z.string().optional().nullable(),
  eventTime: z.string().optional().nullable(),
  color: z.string().max(60).optional().nullable(),
  brand: z.string().max(80).optional().nullable(),
  model: z.string().max(80).optional().nullable(),
  distinguishingFeatures: z.string().max(1000).optional().nullable(),
  rewardInfo: z.string().max(300).optional().nullable(),
  privateClues: z.string().max(2000).optional().nullable(),
  isDraft: z.boolean().optional().default(false),
});

const foundItemSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  category: z.string().min(2).max(60),
  description: z.string().min(10).max(4000),
  campusId: z.string().uuid(),
  locationId: z.string().uuid().optional().nullable(),
  building: z.string().max(120).optional().nullable(),
  specificLocation: z.string().max(240).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  hideExactLocation: z.boolean().optional().default(true),
  eventDate: z.string().optional().nullable(),
  eventTime: z.string().optional().nullable(),
  color: z.string().max(60).optional().nullable(),
  brand: z.string().max(80).optional().nullable(),
  model: z.string().max(80).optional().nullable(),
  visibleCondition: z.string().max(240).optional().nullable(),
  distinguishingFeatures: z.string().max(1000).optional().nullable(),
  finderContactPreference: z.string().max(120).optional().nullable(),
  handoverPreference: z.string().max(240).optional().nullable(),
  privateObservations: z.string().max(2000).optional().nullable(),
  isDraft: z.boolean().optional().default(false),
});

function buildEventTimestamp(eventDate?: string | null, eventTime?: string | null): string | null {
  if (!eventDate) return null;
  const timePart = eventTime && /^\d{2}:\d{2}/.test(eventTime) ? eventTime : '12:00:00';
  const combined = new Date(`${eventDate}T${timePart}`);
  if (Number.isNaN(combined.getTime())) return null;
  return combined.toISOString();
}

export async function triggerAiPipelineForItem(itemId: string, institutionId: string) {
  const supabase = getSupabaseAdmin();

  const { data: item } = await supabase
    .from('items')
    .select(
      'id, institution_id, campus_id, type, title, category, description, color, brand, model, distinguishing_features, building, latitude, longitude, event_timestamp, is_draft'
    )
    .eq('id', itemId)
    .single();

  if (!item || item.is_draft) return null;

  const { data: images } = await supabase
    .from('item_images')
    .select('id, storage_path, public_url')
    .eq('item_id', itemId);

  const imageUrls: Array<{ image_id: string; url: string }> = [];
  for (const img of images ?? []) {
    if (img.public_url) {
      imageUrls.push({ image_id: img.id, url: img.public_url });
    } else if (img.storage_path) {
      const { data: signed } = await supabase.storage
        .from('item-images')
        .createSignedUrl(img.storage_path, 3600);
      if (signed?.signedUrl) {
        imageUrls.push({ image_id: img.id, url: signed.signedUrl });
      }
    }
  }

  const idempotencyKey = `item:${itemId}:${crypto
    .createHash('sha256')
    .update(JSON.stringify({ title: item.title, desc: item.description, imgs: imageUrls.map((i) => i.image_id) }))
    .digest('hex')
    .slice(0, 16)}`;

  const result = await aiClient.processReport({
    item_id: item.id,
    institution_id: institutionId,
    campus_id: item.campus_id,
    type: item.type as 'lost' | 'found',
    title: item.title,
    category: item.category,
    description: item.description,
    color: item.color,
    brand: item.brand,
    model: item.model,
    distinguishing_features: item.distinguishing_features,
    building: item.building,
    latitude: item.latitude,
    longitude: item.longitude,
    event_timestamp: item.event_timestamp,
    image_urls: imageUrls,
    idempotency_key: idempotencyKey,
  });

  if (!result.ok) {
    await supabase
      .from('items')
      .update({ ai_analysis_status: result.unavailable ? 'ai_service_unavailable' : 'failed' })
      .eq('id', itemId);

    await supabase.from('agent_runs').upsert(
      {
        institution_id: institutionId,
        trigger_item_id: itemId,
        idempotency_key: idempotencyKey,
        workflow_type: 'report_investigation',
        current_node: 'supervisor',
        status: 'failed',
        error_message: result.error ?? 'AI service unavailable',
      },
      { onConflict: 'idempotency_key' }
    );
  }

  return result;
}

function redactItemLocationIfNeeded(item: Record<string, unknown>, viewerId: string, viewerRole: string) {
  const isOwnerOrStaff = item.reporter_id === viewerId || viewerRole === 'admin' || viewerRole === 'moderator';
  if (!isOwnerOrStaff && item.hide_exact_location) {
    return {
      ...item,
      specific_location: 'Approximate campus area (exact spot protected)',
      latitude: typeof item.latitude === 'number' ? Number(item.latitude.toFixed(3)) : null,
      longitude: typeof item.longitude === 'number' ? Number(item.longitude.toFixed(3)) : null,
    };
  }
  return item;
}

itemsRouter.post('/lost', requireAuth, async (req, res, next) => {
  try {
    const body = lostItemSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: campusRow } = await supabase
      .from('campuses')
      .select('id')
      .eq('id', body.campusId)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();
    if (!campusRow) {
      throw new AppError('Invalid campus for your institution.', 403, 'CROSS_TENANT_CAMPUS_FORBIDDEN');
    }

    const privateCluesEncrypted = body.privateClues?.trim()
      ? encryptSensitiveText(body.privateClues.trim())
      : null;

    const { data: item, error } = await supabase
      .from('items')
      .insert({
        institution_id: req.user!.institutionId,
        campus_id: body.campusId,
        location_id: body.locationId ?? null,
        reporter_id: req.user!.id,
        type: 'lost',
        status: 'lost',
        is_draft: body.isDraft,
        title: body.title,
        category: body.category,
        description: body.description,
        building: body.building ?? null,
        specific_location: body.specificLocation ?? null,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        hide_exact_location: body.hideExactLocation,
        event_date: body.eventDate ?? null,
        event_time: body.eventTime ?? null,
        event_timestamp: buildEventTimestamp(body.eventDate, body.eventTime),
        color: body.color ?? null,
        brand: body.brand ?? null,
        model: body.model ?? null,
        distinguishing_features: body.distinguishingFeatures ?? null,
        reward_info: body.rewardInfo ?? null,
        private_clues_encrypted: privateCluesEncrypted,
        has_private_clues: Boolean(privateCluesEncrypted),
        ai_analysis_status: body.isDraft ? 'draft' : 'queued',
      })
      .select(SAFE_ITEM_SELECT)
      .single();

    if (error) throw new AppError(`Failed to create lost report: ${error.message}`, 500, 'ITEM_CREATE_FAILED');

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: 'item.lost.created',
      resourceType: 'item',
      resourceId: item.id,
      ipAddress: req.ip ?? null,
    });

    let aiTrigger: unknown = null;
    if (!body.isDraft) {
      aiTrigger = await triggerAiPipelineForItem(item.id, req.user!.institutionId);
    }

    res.status(201).json({ item, aiPipeline: aiTrigger });
  } catch (err) {
    next(err);
  }
});

itemsRouter.post('/found', requireAuth, async (req, res, next) => {
  try {
    const body = foundItemSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: campusRow } = await supabase
      .from('campuses')
      .select('id')
      .eq('id', body.campusId)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();
    if (!campusRow) {
      throw new AppError('Invalid campus for your institution.', 403, 'CROSS_TENANT_CAMPUS_FORBIDDEN');
    }

    const title = body.title?.trim() || `Found ${body.color ? `${body.color} ` : ''}${body.category}`;
    const privateObsEncrypted = body.privateObservations?.trim()
      ? encryptSensitiveText(body.privateObservations.trim())
      : null;

    const { data: item, error } = await supabase
      .from('items')
      .insert({
        institution_id: req.user!.institutionId,
        campus_id: body.campusId,
        location_id: body.locationId ?? null,
        reporter_id: req.user!.id,
        type: 'found',
        status: 'found',
        is_draft: body.isDraft,
        title,
        category: body.category,
        description: body.description,
        building: body.building ?? null,
        specific_location: body.specificLocation ?? null,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        hide_exact_location: body.hideExactLocation,
        event_date: body.eventDate ?? null,
        event_time: body.eventTime ?? null,
        event_timestamp: buildEventTimestamp(body.eventDate, body.eventTime),
        color: body.color ?? null,
        brand: body.brand ?? null,
        model: body.model ?? null,
        visible_condition: body.visibleCondition ?? null,
        distinguishing_features: body.distinguishingFeatures ?? null,
        finder_contact_preference: body.finderContactPreference ?? null,
        handover_preference: body.handoverPreference ?? null,
        private_clues_encrypted: privateObsEncrypted,
        has_private_clues: Boolean(privateObsEncrypted),
        ai_analysis_status: body.isDraft ? 'draft' : 'queued',
      })
      .select(SAFE_ITEM_SELECT)
      .single();

    if (error) throw new AppError(`Failed to create found report: ${error.message}`, 500, 'ITEM_CREATE_FAILED');

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: 'item.found.created',
      resourceType: 'item',
      resourceId: item.id,
      ipAddress: req.ip ?? null,
    });

    let aiTrigger: unknown = null;
    if (!body.isDraft) {
      aiTrigger = await triggerAiPipelineForItem(item.id, req.user!.institutionId);
    }

    res.status(201).json({ item, aiPipeline: aiTrigger });
  } catch (err) {
    next(err);
  }
});

itemsRouter.get('/my-reports', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('items')
      .select(SAFE_ITEM_SELECT)
      .eq('institution_id', req.user!.institutionId)
      .eq('reporter_id', req.user!.id)
      .eq('is_removed', false)
      .order('created_at', { ascending: false });

    if (error) throw new AppError(error.message, 500, 'MY_REPORTS_FETCH_FAILED');
    res.json({ items: data ?? [] });
  } catch (err) {
    next(err);
  }
});

itemsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const campusId = typeof req.query.campusId === 'string' ? req.query.campusId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));
    const offset = (page - 1) * limit;

    let query = supabase
      .from('items')
      .select(SAFE_ITEM_SELECT, { count: 'exact' })
      .eq('institution_id', req.user!.institutionId)
      .eq('is_draft', false)
      .eq('is_removed', false);

    if (type === 'lost' || type === 'found') query = query.eq('type', type);
    if (category && category !== 'all') query = query.ilike('category', category);
    if (campusId && campusId !== 'all') query = query.eq('campus_id', campusId);
    if (status && status !== 'all') query = query.eq('status', status);
    if (dateFrom) query = query.gte('event_date', dateFrom);
    if (dateTo) query = query.lte('event_date', dateTo);
    if (q) {
      query = query.or(
        `title.ilike.%${q}%,description.ilike.%${q}%,category.ilike.%${q}%,brand.ilike.%${q}%,color.ilike.%${q}%,building.ilike.%${q}%`
      );
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw new AppError(error.message, 500, 'ITEMS_FETCH_FAILED');

    const safeItems = (data ?? []).map((item) =>
      redactItemLocationIfNeeded(item as unknown as Record<string, unknown>, req.user!.id, req.user!.role)
    );

    res.json({
      items: safeItems,
      pagination: {
        page,
        limit,
        total: count ?? 0,
        totalPages: Math.ceil((count ?? 0) / limit),
      },
    });
  } catch (err) {
    next(err);
  }
});

itemsRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: item, error } = await supabase
      .from('items')
      .select(SAFE_ITEM_SELECT)
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .eq('is_removed', false)
      .maybeSingle();

    if (error) throw new AppError(error.message, 500, 'ITEM_FETCH_FAILED');
    if (!item) throw new AppError('Item report not found.', 404, 'ITEM_NOT_FOUND');

    if (item.is_draft && item.reporter_id !== req.user!.id && req.user!.role !== 'admin') {
      throw new AppError('Draft item report is private.', 403, 'FORBIDDEN');
    }

    let privateClues: string | null = null;
    if (item.reporter_id === req.user!.id) {
      const { data: clueRow } = await supabase
        .from('items')
        .select('private_clues_encrypted')
        .eq('id', item.id)
        .single();
      if (clueRow?.private_clues_encrypted) {
        privateClues = decryptSensitiveText(clueRow.private_clues_encrypted);
      }
    }

    const { data: agentRuns } = await supabase
      .from('agent_runs')
      .select('*, agent_events(*)')
      .eq('trigger_item_id', item.id)
      .order('created_at', { ascending: false })
      .limit(5);

    const safeItem = redactItemLocationIfNeeded(
      item as unknown as Record<string, unknown>,
      req.user!.id,
      req.user!.role
    );

    res.json({
      item: {
        ...safeItem,
        ...(item.reporter_id === req.user!.id ? { private_clues: privateClues } : {}),
      },
      agentRuns: agentRuns ?? [],
    });
  } catch (err) {
    next(err);
  }
});

const patchItemSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  description: z.string().min(10).max(4000).optional(),
  building: z.string().max(120).optional().nullable(),
  specificLocation: z.string().max(240).optional().nullable(),
  color: z.string().max(60).optional().nullable(),
  brand: z.string().max(80).optional().nullable(),
  model: z.string().max(80).optional().nullable(),
  distinguishingFeatures: z.string().max(1000).optional().nullable(),
  privateClues: z.string().max(2000).optional().nullable(),
  isDraft: z.boolean().optional(),
  status: z.enum(['lost', 'found', 'closed', 'archived']).optional(),
});

itemsRouter.patch('/:id', requireAuth, async (req, res, next) => {
  try {
    const body = patchItemSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: existing } = await supabase
      .from('items')
      .select('id, reporter_id, institution_id, is_draft')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!existing) throw new AppError('Item not found.', 404, 'ITEM_NOT_FOUND');
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (existing.reporter_id !== req.user!.id && !isStaff) {
      throw new AppError('You cannot modify another user report.', 403, 'FORBIDDEN');
    }

    const updatePayload: Record<string, unknown> = {};
    if (body.title !== undefined) updatePayload.title = body.title;
    if (body.description !== undefined) updatePayload.description = body.description;
    if (body.building !== undefined) updatePayload.building = body.building;
    if (body.specificLocation !== undefined) updatePayload.specific_location = body.specificLocation;
    if (body.color !== undefined) updatePayload.color = body.color;
    if (body.brand !== undefined) updatePayload.brand = body.brand;
    if (body.model !== undefined) updatePayload.model = body.model;
    if (body.distinguishingFeatures !== undefined) updatePayload.distinguishing_features = body.distinguishingFeatures;
    if (body.status !== undefined) updatePayload.status = body.status;
    if (body.isDraft !== undefined) updatePayload.is_draft = body.isDraft;
    if (body.privateClues !== undefined) {
      updatePayload.private_clues_encrypted = body.privateClues ? encryptSensitiveText(body.privateClues) : null;
      updatePayload.has_private_clues = Boolean(body.privateClues);
    }

    const { data: updated, error } = await supabase
      .from('items')
      .update(updatePayload)
      .eq('id', existing.id)
      .select(SAFE_ITEM_SELECT)
      .single();

    if (error) throw new AppError(error.message, 500, 'ITEM_UPDATE_FAILED');

    let aiPipeline: unknown = null;
    if (existing.is_draft && body.isDraft === false) {
      aiPipeline = await triggerAiPipelineForItem(updated.id, req.user!.institutionId);
    }

    res.json({ item: updated, aiPipeline });
  } catch (err) {
    next(err);
  }
});

itemsRouter.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase
      .from('items')
      .select('id, reporter_id, institution_id')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!existing) throw new AppError('Item not found.', 404, 'ITEM_NOT_FOUND');
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (existing.reporter_id !== req.user!.id && !isStaff) {
      throw new AppError('You cannot delete another user report.', 403, 'FORBIDDEN');
    }

    const { error } = await supabase
      .from('items')
      .update({ is_removed: true, status: 'archived' })
      .eq('id', existing.id);

    if (error) throw new AppError(error.message, 500, 'ITEM_DELETE_FAILED');

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: 'item.removed',
      resourceType: 'item',
      resourceId: existing.id,
      ipAddress: req.ip ?? null,
    });

    res.status(200).json({ deleted: true, id: existing.id });
  } catch (err) {
    next(err);
  }
});

itemsRouter.post('/:id/images', requireAuth, upload.array('images', 5), async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: item } = await supabase
      .from('items')
      .select('id, reporter_id, institution_id, is_draft')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!item) throw new AppError('Item not found.', 404, 'ITEM_NOT_FOUND');
    if (item.reporter_id !== req.user!.id && req.user!.role !== 'admin') {
      throw new AppError('You cannot upload images to another user report.', 403, 'FORBIDDEN');
    }

    const files = (req.files as Express.Multer.File[]) ?? [];
    if (files.length === 0) {
      throw new AppError('At least one image file is required.', 400, 'NO_FILES_UPLOADED');
    }

    for (const file of files) {
      if (!validateImageMagicBytes(file.buffer, file.mimetype)) {
        throw new AppError('Uploaded file content does not match declared image format.', 400, 'INVALID_IMAGE_SIGNATURE');
      }
    }

    const uploadedRecords = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = file.mimetype.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg';
      const storagePath = `${req.user!.institutionId}/${item.id}/${Date.now()}-${i}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('item-images')
        .upload(storagePath, file.buffer, {
          contentType: file.mimetype,
          upsert: false,
        });

      if (uploadError) {
        throw new AppError(`Storage upload failed: ${uploadError.message}`, 500, 'STORAGE_UPLOAD_FAILED');
      }

      const { data: signed } = await supabase.storage
        .from('item-images')
        .createSignedUrl(storagePath, 60 * 60 * 24 * 7);

      const { data: imgRecord, error: dbErr } = await supabase
        .from('item_images')
        .insert({
          item_id: item.id,
          institution_id: req.user!.institutionId,
          storage_path: storagePath,
          public_url: signed?.signedUrl ?? `${env.SUPABASE_URL}/storage/v1/object/authenticated/item-images/${storagePath}`,
          mime_type: file.mimetype,
          file_size_bytes: file.size,
          is_primary: i === 0,
        })
        .select('*')
        .single();

      if (dbErr) throw new AppError(dbErr.message, 500, 'IMAGE_RECORD_FAILED');
      uploadedRecords.push(imgRecord);
    }

    let aiPipeline: unknown = null;
    if (!item.is_draft) {
      aiPipeline = await triggerAiPipelineForItem(item.id, req.user!.institutionId);
    }

    res.status(201).json({ images: uploadedRecords, aiPipeline });
  } catch (err) {
    next(err);
  }
});

// Feature 1: Search by Image (OpenCLIP + Gemini Vision + pgvector hybrid retrieval)
itemsRouter.post('/search-by-image', requireAuth, upload.single('image'), async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) {
      throw new AppError('An image file is required for visual search.', 400, 'IMAGE_REQUIRED');
    }
    if (!validateImageMagicBytes(file.buffer, file.mimetype)) {
      throw new AppError('Uploaded file content does not match declared image format.', 400, 'INVALID_IMAGE_SIGNATURE');
    }
    const targetType = req.body?.targetType === 'lost' ? 'lost' : 'found';
    const queryHint = typeof req.body?.hint === 'string' ? req.body.hint : '';

    const aiRes = await aiClient.searchByImage({
      institution_id: req.user!.institutionId,
      target_type: targetType,
      image_base64: file.buffer.toString('base64'),
      query_hint: queryHint,
      limit: 12,
    });

    if (!aiRes.ok || !aiRes.data) {
      throw new AppError(aiRes.error || 'Visual search AI service unavailable.', 503, 'AI_SERVICE_UNAVAILABLE');
    }

    const resultIds = aiRes.data.results.map((r) => r.item_id);
    const supabase = getSupabaseAdmin();
    let enrichedItems: Record<string, unknown>[] = [];
    if (resultIds.length > 0) {
      const { data: rows } = await supabase
        .from('items')
        .select(SAFE_ITEM_SELECT)
        .in('id', resultIds)
        .eq('institution_id', req.user!.institutionId)
        .eq('is_removed', false);

      const rowMap = new Map((rows ?? []).map((r) => [r.id, r]));
      enrichedItems = aiRes.data.results
        .map((r) => {
          const item = rowMap.get(r.item_id);
          if (!item) return null;
          return {
            item: redactItemLocationIfNeeded(item as unknown as Record<string, unknown>, req.user!.id, req.user!.role),
            overall_score: r.overall_score,
            visual_score: r.visual_score,
            description_score: r.description_score,
            explanation: r.explanation,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    }

    res.json({
      visionAnalysis: aiRes.data.vision_analysis,
      embeddingGenerated: aiRes.data.embedding_generated,
      results: enrichedItems,
    });
  } catch (err) {
    next(err);
  }
});

// Feature 2: Conversational Lost / Found Reporting
const conversationalSchema = z.object({
  sessionId: z.string().uuid().optional(),
  reportType: z.enum(['lost', 'found']),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1) })).min(1),
  currentFields: z.record(z.unknown()).optional().default({}),
});

itemsRouter.post('/conversational', requireAuth, async (req, res, next) => {
  try {
    const body = conversationalSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const aiRes = await aiClient.conversationalExtract({
      report_type: body.reportType,
      messages: body.messages,
      current_fields: body.currentFields,
    });

    if (!aiRes.ok || !aiRes.data) {
      throw new AppError(aiRes.error || 'Conversational AI service unavailable.', 503, 'AI_SERVICE_UNAVAILABLE');
    }

    const nextMessages = [
      ...body.messages,
      { role: 'assistant', content: aiRes.data.assistant_reply },
    ];

    let sessionId = body.sessionId;
    if (sessionId) {
      await supabase
        .from('conversational_reports')
        .update({
          extracted_fields: aiRes.data.extracted_fields,
          messages: nextMessages,
        })
        .eq('id', sessionId)
        .eq('user_id', req.user!.id);
    } else {
      const { data: createdSession } = await supabase
        .from('conversational_reports')
        .insert({
          institution_id: req.user!.institutionId,
          user_id: req.user!.id,
          report_type: body.reportType,
          extracted_fields: aiRes.data.extracted_fields,
          messages: nextMessages,
        })
        .select('id')
        .single();
      sessionId = createdSession?.id;
    }

    res.json({
      sessionId,
      extractedFields: aiRes.data.extracted_fields,
      assistantReply: aiRes.data.assistant_reply,
      readyToSubmit: aiRes.data.ready_to_submit,
      isSimulated: aiRes.data.is_simulated,
    });
  } catch (err) {
    next(err);
  }
});
