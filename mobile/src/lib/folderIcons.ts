import type { Ionicons } from '@expo/vector-icons';
import { resolveFolderIcon, type FolderIconKey } from '@shared/folder-icons';

export const FOLDER_IONICONS: Record<FolderIconKey, keyof typeof Ionicons.glyphMap> = {
  folder: 'folder-outline',
  movies: 'film-outline',
  hollywood: 'star-outline',
  regional: 'ticket-outline',
  series: 'tv-outline',
  anime: 'sparkles-outline',
  animated: 'color-palette-outline',
  cartoon: 'happy-outline',
  music: 'musical-notes-outline',
  musicVideo: 'disc-outline',
  documentary: 'globe-outline',
  comedy: 'mic-outline',
  sports: 'trophy-outline',
  gaming: 'game-controller-outline',
  education: 'school-outline',
  horror: 'skull-outline',
  scifi: 'planet-outline',
  clips: 'videocam-outline',
  family: 'people-outline',
};

export function getFolderIconName(folderName: string): keyof typeof Ionicons.glyphMap {
  return FOLDER_IONICONS[resolveFolderIcon(folderName)];
}
