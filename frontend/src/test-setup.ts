import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";

// Give async React Query + jsdom updates comfortable headroom under parallel test runs.
configure({ asyncUtilTimeout: 4000 });
