import { useEffect, useState } from 'react';
import { artworkRoles, type ArtworkRole } from '@sketchtalk/contracts/artworkPolicy';
import { getArtworkPreview } from './projectsApi';

const labels: Record<ArtworkRole, string> = {
  background: 'Setting', prop: 'Object', notice: 'Notice pose', reach: 'Reach pose', hold: 'Grip pose', react: 'Reaction pose',
};

type PreviewState = { images: Array<{ role: ArtworkRole; url: string }> } | 'error' | null;

export function ArtworkPreview({ projectId, setId, getToken, onReady }: {
  projectId: string; setId: string; getToken: () => Promise<string>; onReady: (setId: string) => void;
}) {
  const [previews, setPreviews] = useState<PreviewState>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const urls: string[] = [];
    void (async () => {
      try {
        const token = await getToken();
        const result = await Promise.all(artworkRoles.map(async (role) => ({
          role, blob: await getArtworkPreview(token, projectId, setId, role, controller.signal),
        })));
        if (controller.signal.aborted) return;
        const images = result.map(({ role, blob }) => {
          const url = URL.createObjectURL(blob);
          urls.push(url);
          return { role, url };
        });
        await Promise.all(images.map(({ url }) => {
          const image = new Image();
          image.src = url;
          return image.decode();
        }));
        if (controller.signal.aborted) return;
        setPreviews({ images });
        onReady(setId);
      } catch {
        if (!controller.signal.aborted) setPreviews('error');
      }
    })();
    return () => {
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [projectId, setId, getToken, onReady, attempt]);

  return (
    <div className="project-artwork-preview">
      <h3>Artwork for this draft</h3>
      {previews === 'error' ? (
        <p role="alert">The artwork preview could not load. <button type="button" className="project-edit-button" onClick={() => {
          setPreviews(null);
          setAttempt((value) => value + 1);
        }}>Load again</button></p>
      ) : previews === null ? <p role="status">Loading the artwork…</p> : (
        <div className="project-artwork-grid">
          {previews.images.map(({ role, url }) => (
            <figure key={role}><img src={url} alt={labels[role]} /><figcaption>{labels[role]}</figcaption></figure>
          ))}
        </div>
      )}
    </div>
  );
}
