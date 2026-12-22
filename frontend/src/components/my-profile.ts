'use client';

import { useMine } from '@/lib/api';
import type { Profile } from '@/lib/types';

export interface MyProfile {
  profile: Profile;
  phone: string | null;
}

export const useMyProfile = () => useMine<MyProfile>('/me/profile');
