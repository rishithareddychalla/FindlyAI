import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Lock, Save, Send } from 'lucide-react';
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

const lostSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters'),
  category: z.string().min(2, 'Select a category'),
  description: z.string().min(10, 'Provide at least 10 characters of description'),
  campusId: z.string().uuid('Select a campus'),
  building: z.string().optional(),
  specificLocation: z.string().optional(),
  eventDate: z.string().optional(),
  eventTime: z.string().optional(),
  color: z.string().optional(),
  brand: z.string().optional(),
  model: z.string().optional(),
  distinguishingFeatures: z.string().optional(),
  rewardInfo: z.string().optional(),
  privateClues: z.string().optional(),
  hideExactLocation: z.boolean().default(false),
});

type LostFormValues = z.infer<typeof lostSchema>;

export function ReportLostPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [files, setFiles] = useState<File[]>([]);
  const [coords, setCoords] = useState<[number, number] | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: campusData } = useQuery({
    queryKey: ['campuses'],
    queryFn: () => api.get<{ campuses: Campus[] }>('/campuses'),
  });
  const campuses = campusData?.campuses ?? [];

  const form = useForm<LostFormValues>({
    resolver: zodResolver(lostSchema),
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
      distinguishingFeatures: '',
      rewardInfo: '',
      privateClues: '',
      hideExactLocation: false,
    },
  });

  useEffect(() => {
    if (campuses.length > 0 && !form.getValues('campusId')) {
      form.setValue('campusId', campuses[0].id);
    }
  }, [campuses, form]);

  const submitReport = async (values: LostFormValues, isDraft: boolean) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await api.post<{ item: ItemReport }>('/items/lost', {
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
      setSubmitError(err instanceof Error ? err.message : 'Failed to submit lost report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Report a Lost Belonging</h1>
        <p className="text-sm text-muted-foreground">
          Multi-step report with encrypted private ownership clues and autonomous AI investigation.
        </p>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-4 gap-2 text-xs">
        {['1. Item Details', '2. Photos', '3. Last Seen', '4. Private Clues'].map((label, idx) => {
          const active = step === idx + 1;
          const completed = step > idx + 1;
          return (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx + 1)}
              className={`rounded-lg border px-3 py-2 text-left font-medium transition-colors flex items-center justify-between ${
                active
                  ? 'border-primary bg-primary/15 text-primary'
                  : completed
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                    : 'border-border bg-surface/40 text-muted-foreground'
              }`}
            >
              <span className="truncate">{label}</span>
              {completed && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>
          );
        })}
      </div>

      {submitError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          {submitError}
        </div>
      )}

      <form className="space-y-6">
        {step === 1 && (
          <Card>
            <CardHeader>
              <CardTitle>Item Information & Visual Attributes</CardTitle>
              <CardDescription>Provide clear details so our Semantic Matching Agent can compare candidates accurately.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-xs font-medium mb-1 block">Item Title *</label>
                <Input {...form.register('title')} placeholder="e.g., Navy Blue Herschel Backpack" />
                {form.formState.errors.title && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.title.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                <div>
                  <label className="text-xs font-medium mb-1 block">Primary Color</label>
                  <Input {...form.register('color')} placeholder="e.g., Navy Blue" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium mb-1 block">Brand</label>
                  <Input {...form.register('brand')} placeholder="e.g., Herschel, Apple, Hydro Flask" />
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Model</label>
                  <Input {...form.register('model')} placeholder="e.g., Classic XL, AirPods Pro 2" />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium mb-1 block">Detailed Description *</label>
                <Textarea
                  {...form.register('description')}
                  placeholder="Describe size, material, visible wear, and anything helpful to spot it..."
                />
                {form.formState.errors.description && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.description.message}</p>
                )}
              </div>

              <div>
                <label className="text-xs font-medium mb-1 block">Visible Distinguishing Features</label>
                <Input {...form.register('distinguishingFeatures')} placeholder="e.g., Silver carabiner clipped on outside strap" />
              </div>
            </CardContent>
          </Card>
        )}

        {step === 2 && (
          <Card>
            <CardHeader>
              <CardTitle>Item Photographs</CardTitle>
              <CardDescription>Upload photos of your item (or a similar reference photo). Images are analysed by OpenCLIP + Gemini Vision.</CardDescription>
            </CardHeader>
            <CardContent>
              <ImageUploader files={files} onChange={setFiles} />
            </CardContent>
          </Card>
        )}

        {step === 3 && (
          <Card>
            <CardHeader>
              <CardTitle>Last Seen Location & Time</CardTitle>
              <CardDescription>Used for spatiotemporal compatibility scoring.</CardDescription>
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
                  <Input {...form.register('building')} placeholder="e.g., Central Library" />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium mb-1 block">Specific Location</label>
                <Input {...form.register('specificLocation')} placeholder="e.g., 2nd Floor Quiet Study Wing, Table 14" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium mb-1 block">Last Seen Date</label>
                  <Input type="date" {...form.register('eventDate')} />
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Approximate Time</label>
                  <Input type="time" {...form.register('eventTime')} />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" {...form.register('hideExactLocation')} className="rounded border-border" />
                Hide exact spot coordinates from public discovery listings
              </label>

              <div className="space-y-1.5">
                <p className="text-xs font-medium">Optional Approximate Map Pin (click map to place)</p>
                <CampusMap
                  heightClass="h-60"
                  selectedCoordinates={coords}
                  onSelectCoordinates={(lat, lng) => setCoords([lat, lng])}
                />
              </div>
            </CardContent>
          </Card>
        )}

        {step === 4 && (
          <Card className="border-primary/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-primary" />
                Private Ownership Clues (Never Publicly Visible)
              </CardTitle>
              <CardDescription>
                Encrypted at rest and used strictly by the Verification Agent to challenge claimants. Never displayed on listings or notifications.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-xs font-medium mb-1 block">Private Identifying Clues</label>
                <Textarea
                  {...form.register('privateClues')}
                  rows={4}
                  placeholder="e.g., Small red rocket sticker inside the front pocket, engraved initials 'A.R.' on the inside tag, 2 library receipts inside..."
                />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Optional Reward Information</label>
                <Input {...form.register('rewardInfo')} placeholder="Optional thank-you note or reward" />
              </div>
            </CardContent>
          </Card>
        )}

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex gap-2">
            {step > 1 && (
              <Button type="button" variant="outline" onClick={() => setStep((s) => s - 1)}>
                <ChevronLeft className="h-4 w-4" />
                Back
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={form.handleSubmit((v) => submitReport(v, true))}
            >
              <Save className="h-4 w-4" />
              Save Draft
            </Button>
          </div>

          <div className="flex gap-2">
            {step < 4 ? (
              <Button type="button" onClick={() => setStep((s) => s + 1)}>
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                disabled={submitting}
                onClick={form.handleSubmit((v) => submitReport(v, false))}
              >
                <Send className="h-4 w-4" />
                {submitting ? 'Submitting & Running AI...' : 'Submit Lost Report'}
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
