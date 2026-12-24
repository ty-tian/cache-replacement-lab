module guard_detector(
  input logic clk, reset, valid,
  input logic [2:0] site,
  input logic [25:0] line_addr,
  output logic low_priority
);
  logic [25:0] last [0:7];
  logic [2:0] count [0:7];
  logic [7:0] seen;
  wire sequential = seen[site] && (&last[site]) == 0 &&
                    line_addr == last[site] + 26'd1;
  // Decision for the current access, sampled before the rising edge.
  assign low_priority = valid && !reset && sequential && count[site] >= 3;
  always_ff @(posedge clk) begin
    if (reset) seen <= 0;
    else if (valid) begin
      seen[site] <= 1;
      last[site] <= line_addr;
      if (!sequential) count[site] <= 0;
      else if (count[site] != 7) count[site] <= count[site] + 1'b1;
    end
  end
endmodule
