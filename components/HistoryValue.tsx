import React, { useRef } from 'react';

export const singleLine = (value: string) => value.replace(/\r\n?|\n/g, '↵');

// A swipe over a historical value must not activate its button or transaction row.
export default function HistoryValue({ children }: React.PropsWithChildren) {
  const start = useRef(0);
  const dragged = useRef(false);
  return (
    <span className="inline-block max-w-full overflow-x-auto whitespace-pre align-middle no-scrollbar"
      onPointerDownCapture={event => {
        start.current = event.clientX;
        dragged.current = false;
      }}
      onPointerMoveCapture={event => {
        if (Math.abs(event.clientX - start.current) > 6) dragged.current = true;
      }}
      onPointerCancelCapture={() => { dragged.current = true; }}
      onClickCapture={event => {
        // Keyboard activation has no pointer sequence.
        if (event.detail && dragged.current) event.stopPropagation();
      }}
    >{children}</span>
  );
}
