import React, { useState } from "react";
import { PageHeader, EmptyState } from "../components/ui";
import { Card } from "../components/Card";
import { Select } from "../components/Select";

interface Schedule {
  id: string;
  name: string;
  interval: string;
  nextRun: string;
  status: "active" | "inactive";
}

const Scheduler: React.FC = () => {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newScheduleName, setNewScheduleName] = useState("");
  const [newScheduleInterval, setNewScheduleInterval] = useState("15");

  const handleCreateSchedule = () => {
    if (newScheduleName.trim() === "") return;

    const newSchedule: Schedule = {
      id: String(schedules.length + 1),
      name: newScheduleName,
      interval: `${newScheduleInterval} minutes`,
      nextRun: "In 15 minutes",
      status: "active",
    };

    setSchedules([...schedules, newSchedule]);
    setNewScheduleName("");
    setNewScheduleInterval("15");
    setIsModalOpen(false);
  };

  const handleToggleSchedule = (id: string) => {
    setSchedules(
      schedules.map((schedule) =>
        schedule.id === id
          ? {
              ...schedule,
              status: schedule.status === "active" ? "inactive" : "active",
            }
          : schedule,
      ),
    );
  };

  return (
    <div className="page stack">
      <PageHeader
        title="Scheduler"
        subtitle="Automate content clipping intervals and live ingest workflows."
        actions={
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="btn-primary"
          >
            New Schedule
          </button>
        }
      />

      <div className="page-content">
        {schedules.length === 0 ? (
          <EmptyState
            title="No schedules yet"
            action={
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="btn-primary"
              >
                New Schedule
              </button>
            }
          >
            Create your first clip schedule to automate content creation.
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {schedules.map((schedule) => (
              <Card key={schedule.id} className="p-4 stack">
                <div className="flex justify-between items-start">
                  <h3 className="text-lg font-semibold">{schedule.name}</h3>
                  <button
                    type="button"
                    onClick={() => handleToggleSchedule(schedule.id)}
                    className="badge cursor-pointer"
                  >
                    {schedule.status}
                  </button>
                </div>
                <p className="text-sm text-secondary">
                  Interval: {schedule.interval}
                </p>
                <p className="text-sm text-secondary">
                  Next run: {schedule.nextRun}
                </p>
              </Card>
            ))}
          </div>
        )}
      </div>

      {isModalOpen && (
        <div
          className="modal-overlay"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "grid",
            placeItems: "center",
            zIndex: 50,
          }}
        >
          <div
            className="card stack"
            style={{
              width: "100%",
              maxWidth: "400px",
              background: "var(--surface-1)",
            }}
          >
            <h2 className="card-title">Create New Schedule</h2>
            <div>
              <label className="block text-sm font-medium mb-1">
                Schedule Name
              </label>
              <input
                type="text"
                className="input"
                value={newScheduleName}
                onChange={(e) => setNewScheduleName(e.target.value)}
                placeholder="e.g. Daily Stream Highlights"
              />
            </div>
            <div>
              <Select
                label="Interval"
                value={newScheduleInterval}
                onChange={setNewScheduleInterval}
                options={[
                  { label: "15 minutes", value: "15" },
                  { label: "30 minutes", value: "30" },
                  { label: "60 minutes", value: "60" },
                  { label: "120 minutes", value: "120" },
                ]}
              />
            </div>
            <div className="row end gap-2">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setIsModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleCreateSchedule}
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Scheduler;
