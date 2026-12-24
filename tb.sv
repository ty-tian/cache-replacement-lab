module tb;
  logic clk=0, reset=1, valid=0;
  logic [2:0] site;
  logic [25:0] line_addr;
  wire low_priority;
  guard_detector dut(.*);
  always #5 clk = ~clk;
  task automatic check(input integer s, a, input bit en, expected);
    @(negedge clk);
    site=s; line_addr=a; valid=en;
    #1;
    if (low_priority !== expected)
      $fatal(1,"site=%0d line=%0d expected=%b got=%b",s,a,expected,low_priority);
  endtask
  initial begin
    $dumpfile("guard.vcd"); $dumpvars(0,tb);
    @(posedge clk); #1 reset=0;
    for(integer i=0;i<4;i++) check(0,i,1,0);
    check(1,4,1,0);
    check(0,99,0,0);
    for(integer i=4;i<14;i++) check(0,i,1,1);
    check(0,13,1,0);
    check(0,14,1,0);
    check(0,99,1,0);
    for(integer i=0;i<5;i++) check(2,67108859+i,1,i==4);
    check(2,0,1,0);
    @(negedge clk); reset=1;
    @(posedge clk); #1 reset=0;
    check(0,100,1,0);
    $display("PASS guard_detector"); $finish;
  end
endmodule
