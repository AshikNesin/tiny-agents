"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";

import { cn } from "./lib/utils";
import { Button } from "./button";
import { XIcon } from "lucide-react";
import { useBackToClose } from "./use-back-to-close";

export const overlayClass =
  "fixed inset-0 isolate z-50 bg-black/40 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none dark:bg-black/70";

export const panelTransitionClass =
  "transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0 motion-reduce:transition-none";

const dialogSizes = {
  sm: "max-w-[400px]",
  md: "max-w-[480px]",
  lg: "max-w-[540px]",
  xl: "max-w-[880px]",
} as const;

const dialogPanelClass =
  "fixed left-1/2 z-50 -translate-x-1/2 flex w-[calc(100%-2rem)] flex-col gap-4 rounded-2xl border border-border bg-popover p-5 text-sm text-popover-foreground shadow-xl outline-none";

function panelPlacement(position: "center" | "top") {
  return position === "top"
    ? "top-[12dvh] max-h-[calc(88dvh-1rem)]"
    : "top-1/2 max-h-[calc(100dvh-2rem)] -translate-y-1/2";
}

const DialogPointerDismissContext = React.createContext<{ current: boolean }>({ current: true });

function Dialog({
  open: controlledOpen,
  defaultOpen,
  onOpenChange,
  closeOnBack = true,
  ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Root>, "onOpenChange"> & {
  onOpenChange?: (open: boolean) => void;
  closeOnBack?: boolean;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen ?? false);
  const open = controlledOpen ?? uncontrolledOpen;
  const pointerDismiss = React.useRef(true);
  const handleOpenChange = (next: boolean, details: DialogPrimitive.Root.ChangeEventDetails) => {
    if (!next && details.reason === "outside-press" && !pointerDismiss.current) {
      details.cancel();
      return;
    }
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const close = React.useCallback(() => {
    setUncontrolledOpen(false);
    onOpenChange?.(false);
  }, [onOpenChange]);
  useBackToClose(open && closeOnBack, close);
  return (
    <DialogPointerDismissContext.Provider value={pointerDismiss}>
      <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange} {...props} />
    </DialogPointerDismissContext.Provider>
  );
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Backdrop>) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(overlayClass, className)}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  size = "sm",
  position = "center",
  dismissOnOutsideClick = true,
  ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Popup>, "render" | "className"> & {
  className?: string;
  showCloseButton?: boolean;
  dismissOnOutsideClick?: boolean;
  size?: keyof typeof dialogSizes;
  position?: "center" | "top";
}) {
  const pointerDismiss = React.useContext(DialogPointerDismissContext);
  React.useEffect(() => {
    pointerDismiss.current = dismissOnOutsideClick;
  }, [pointerDismiss, dismissOnOutsideClick]);

  return (
    <DialogPortal>
      <DialogPrimitive.Backdrop data-slot="dialog-overlay" className={overlayClass} />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        {...props}
        className={cn(
          dialogPanelClass,
          panelTransitionClass,
          panelPlacement(position),
          dialogSizes[size],
          className,
        )}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={<Button variant="ghost" className="absolute top-4 right-4" size="icon-sm" />}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn("-mx-5 -my-1 min-h-0 flex-1 overflow-y-auto px-5 py-1", className)}
      {...props}
    />
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex shrink-0 flex-col gap-2", className)}
      {...props}
    />
  );
}

export const dialogFooterClass =
  "flex shrink-0 flex-col-reverse gap-2 max-sm:*:w-full sm:flex-row sm:items-center sm:justify-end";

function DialogFooter({
  start,
  showCloseButton = false,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "className"> & {
  start?: React.ReactNode;
  showCloseButton?: boolean;
}) {
  return (
    <div data-slot="dialog-footer" className={dialogFooterClass} {...props}>
      {start && (
        <div className="flex flex-col gap-2 max-sm:*:w-full sm:mr-auto sm:flex-row sm:items-center">
          {start}
        </div>
      )}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>Close</DialogPrimitive.Close>
      )}
      {children}
    </div>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-base leading-snug font-medium", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
