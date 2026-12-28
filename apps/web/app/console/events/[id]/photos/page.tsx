import PhotosHome from "./PhotosHome";

export default async function ConsoleEvidencePhotosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <section className="console-page"><PhotosHome key={id} eventId={id} /></section>;
}
