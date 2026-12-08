import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Lock, Save, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { CampusMap } from '@/components/findly/CampusMap';
import { ImageUploader } from '@/components/findly/ImageUploader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import type { Campus, ItemReport } from '@/types';

const CATEGORIES = ['Backpack', 'Electronics', 'Wallet / ID', 'Keys', 'Water Bottle', 'Clothing', 'Books / Notes', 'Accessories', 'Other'];

const foundSchema = z.object({
  title: z.string().optional(),
  category: z.string().min(2),
  description: z.string().min(10, 'Provide at least 10 characters of description'),
  campusId: z.string().uuid('Select a campus'),
  building: z.string().optional(),
  specificLocation: z.string().optional(),
  eventDate: z.string().optional(),
  eventTime: z.string().optional(),
  color: z.string().optional(),
  brand: z.string().optional(),
  model: z.string().optional(),
  visibleCondition: z.string().optional(),
  distinguishingFeatures: z.string().optional(),
  finderContactPreference: z.string().optional(),
  handoverPreference: z.string().optional(),
  privateObservations: z.string().optional(),
  hideExactLocation: z.boolean().default(true),
});

type FoundFormValues = z.infer<typeof foundSchema>;

export function ReportFoundPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [files, setFiles] = useState<File[]>([]);
  const [coords, setCoords] = useState<[number, number] | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: campusData } = useQuery({
    queryKey: ['campuses'],
    queryFn: () => api.get<{ campuses: Campus[] }>('/campuses'),
  });
  const campuses = campusData?.campuses ?? [];

  const form = useForm<FoundFormValues>({
    resolver: zodResolver(foundSchema),
    defaultValues: {
      title: '',
      category: 'Backpack',
      description: '',
      campusId: profile?.campus_id || '',
      building: '',
      specificLocation: '',
      eventDate: new Date().toISOString().slice(0, 10),
      eventTime: '',
      color: '',
      brand: '',
      model: '',
      visibleCondition: 'Good condition',
      distinguishingFeatures: '',
      finderContactPreference: 'In-app handover coordination',
      handoverPreference: 'Campus Security / Library Front Desk',
      privateObservations: '',
      hideExactLocation: true,
    },
  });

  useEffect(() => {
    if (campuses.length > 0 && !form.getValues('campusId')) {
      form.setValue('campusId', campuses[0].id);
    }
  }, [campuses, form]);

  const submitFound = async (values: FoundFormValues, isDraft: boolean) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await api.post<{ item: ItemReport }>('/items/found', {
        ...values,
        latitude: coords?.[0] ?? null,
        longitude: coords?.[1] ?? null,
        isDraft,
      });

      if (files.length > 0) {
        const fd = new FormData();
        files.forEach((f) => fd.append('images', f));
        await api.post(`/items/${created.item.id}/images`, fd);
      }

      navigate(`/items/${created.item.id}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to submit found report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Report a Found Item</h1>
        <p className="text-sm text-muted-foreground">
          Upload photos and safe details. Sensitive internal contents stay private for claimant verification.
        </p>
      </div>

      {submitError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          {submitError}
        </div>
      )}

      <form className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Found Item Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-medium mb-1 block">Title (optional)</label>
                <Input {...form.register('title')} placeholder="e.g., Dark Blue Backpack near Library" />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Category *</label>
                <select
                  {...form.register('category')}
                  className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-medium mb-1 block">Color</label>
                <Input {...form.register('color')} placeholder="e.g., Dark Blue" />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Brand</label>
                <Input {...form.register('brand')} placeholder="Visible brand (if any)" />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Visible Condition</label>
                <Input {...form.register('visibleCondition')} placeholder="Good / Scuffed" />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium mb-1 block">Public Description *</label>
              <Textarea
                {...form.register('description')}
                placeholder="Describe visible exterior appearance without exposing private wallet/pocket contents..."
              />
              {form.formState.errors.description && (
                <p className="text-xs text-destructive mt-1">{form.formState.errors.description.message}</p>
              )}
            </div>

            <div>
              <label className="text-xs font-medium mb-1 block">Visible Distinguishing Characteristics</label>
              <Input {...form.register('distinguishingFeatures')} placeholder="e.g., Zipper pull missing on side pocket" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Photographs</CardTitle>
          </CardHeader>
          <CardContent>
            <ImageUploader files={files} onChange={setFiles} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Where & When Found</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-medium mb-1 block">Campus *</label>
                <select
                  {...form.register('campusId')}
                  className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
                >
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Building</label>
                <Input {...form.register('building')} placeholder="e.g., Central Library Entrance" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-medium mb-1 block">Specific Spot</label>
                <Input {...form.register('specificLocation')} placeholder="Outside main turnstiles" />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Found Date</label>
                <Input type="date" {...form.register('eventDate')} />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Found Time</label>
                <Input type="time" {...form.register('eventTime')} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-medium mb-1 block">Contact Preference</label>
                <Input {...form.register('finderContactPreference')} />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Secure Handover Preference</label>
                <Input {...form.register('handoverPreference')} />
              </div>
            </div>

            <CampusMap
              heightClass="h-56"
              selectedCoordinates={coords}
              onSelectCoordinates={(lat, lng) => setCoords([lat, lng])}
            />
          </CardContent>
        </Card>

        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-primary" />
              Private Observations (Hidden from Public Listings)
            </CardTitle>
            <CardDescription>
              Note hidden contents, stickers inside pockets, or IDs seen inside. Used exclusively for claimant verification.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Textarea
              {...form.register('privateObservations')}
              rows={3}
              placeholder="e.g., Red rocket sticker inside front pocket, blue notebook with math notes..."
            />
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={form.handleSubmit((v) => submitFound(v, true))}
          >
            <Save className="h-4 w-4" />
            Save Draft
          </Button>
          <Button
            type="button"
            disabled={submitting}
            onClick={form.handleSubmit((v) => submitFound(v, false))}
          >
            <Send className="h-4 w-4" />
            {submitting ? 'Submitting & Running AI...' : 'Submit Found Report'}
          </Button>
        </div>
      </form>
    </div>
  );
}
