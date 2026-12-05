import type { Effect, Instrument } from "../instruments";
import type { Channel, Song } from "../model";
import type { AssetView } from "../resource-identity";

export const uniqueId = (): string => crypto.randomUUID();
export type EffectClipboardProps = {
  readonly copiedEffect: Effect | null;
  readonly onCopyEffect: (effect: Effect) => void;
};
export type InstrumentPanelProps = EffectClipboardProps & {
  readonly channel: Channel;
  readonly assets: readonly AssetView[];
  readonly selectedInstrument: number;
  readonly onSelectInstrument: (index: number) => void;
  readonly onCopyInstrument: () => void;
  readonly onPasteInstrument: () => void;
  readonly onEdit: (recipe: (channel: Channel) => void) => void;
  readonly onPreviewInstrument: (
    instrumentIndex: number,
    recipe: ((instrument: Instrument) => void) | null,
  ) => void;
  readonly onAddAssets: () => void;
  readonly onDialogChange: (open: boolean) => void;
};
export type AutomationPanelProps = EffectClipboardProps & {
  readonly channel: Channel;
  readonly song: Song;
  readonly bar: number;
  readonly onEdit: (recipe: (channel: Channel) => void) => void;
  readonly onPreview: (recipe: ((channel: Channel) => void) | null) => void;
};
export type InstrumentRecipe = (recipe: (instrument: Instrument) => void) => void;
export type InstrumentPreview = (recipe: ((instrument: Instrument) => void) | null) => void;
export type ChannelPreview = (recipe: ((channel: Channel) => void) | null) => void;
export type ChannelRecipe = (recipe: (channel: Channel) => void) => void;
