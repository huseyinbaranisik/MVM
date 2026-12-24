'use no memo'; // widget kütüphanesi React Compiler dönüşümünü desteklemiyor

import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { addTrackerValue } from '@/db/repos/trackers';
import { today } from '@/services/dates';
import { syncStepCounter } from '@/services/stepCounter';
import { syncWaterReminders } from '@/services/waterReminderSync';
import { getWidgetData } from '@/widget/data';
import { TodayWidget } from '@/widget/TodayWidget';

export const WIDGET_NAME = 'Today';

/** Widget olayları (uygulama kapalıyken de arka planda çalışır). */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetAction === 'WIDGET_DELETED') return;
  try {
    // widget yenilenirken (30 dk'da bir ve dokununca) donanım sayacını da oku: uygulama hiç açılmasa da adımlar güne düşer
    if (props.widgetAction === 'WIDGET_UPDATE' || props.widgetAction === 'WIDGET_CLICK') await syncStepCounter().catch(() => 'idle');
    if (props.widgetAction === 'WIDGET_CLICK' && props.clickAction === 'ADD_WATER') {
      const d = await getWidgetData();
      if (d.signedIn) await addTrackerValue('water', today(), d.glassMl);
    }
    props.renderWidget(<TodayWidget data={await getWidgetData()} size={props.widgetInfo} />);
    if (props.widgetAction === 'WIDGET_CLICK') await syncWaterReminders(); // eklenen bardak hatırlatmaya da yansısın
  } catch (e) {
    console.warn('Widget güncellenemedi', e);
  }
}
