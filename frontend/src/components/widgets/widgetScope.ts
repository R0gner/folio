import { createContext } from 'react';

/** Id of the dashboard a tile is on; null where there is none to edit (a preview). */
export const WidgetDashboardContext = createContext<string | null>(null);
